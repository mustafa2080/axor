# معمارية AXOR

> **الحالة:** متكتب من الكود نفسه ومن الـ ADRs بعد الجولة الرابعة من المراجعة (2026-12-01).
> الوثيقة بتوصف اللي **موجود فعلاً في الملفات**. أي حاجة مقترحة ومش مبنية مكتوب جنبها «اقتراح»،
> وأي حاجة ما اتجربتش مكتوب جنبها «ما اتجربش». القرار نفسه مكانه `docs/adr/`، والوثيقة دي بتشاور
> عليه ومبتنسخهوش. لو فيه تعارض، الكود والـ ADR هما المرجع.

## 1. الوثيقة دي بتغطي إيه وتتقري إزاي

| عايز تعرف | روح على |
|---|---|
| النظام ده إيه وإيه اللي مش جواه | القسم 2 |
| المكونات والنشر المقترح | القسم 3 |
| طبقات الخادم واتجاه الـ import المسموح | القسم 4 |
| تلات رحلات كاملة خطوة بخطوة | القسم 5 |
| الجداول وعلاقاتها | القسم 6 |
| عزل بيانات الشركات: مبني إزاي، والحارس بيثبت إيه وما بيثبتش إيه | القسم 7 |
| نظام جديد (STARK أو CAPRINA) يركب إزاي (اقتراح) | القسم 8 |
| المخاطر مترتبة وحالة كل واحد | القسم 9 |
| اللي ما اتراجعش أو ما اتأكدش | القسم 10 |
| الـ ADRs والوثائق المرتبطة | القسم 11 |

الوثائق التانية في نفس المجلد:

| الملف | بيغطي |
|---|---|
| [identity-and-authorization.md](./identity-and-authorization.md) | التسجيل والدخول والجلسات وجدول الصلاحيات |
| [subscription-lifecycle.md](./subscription-lifecycle.md) | التجارب والاشتراكات: الحالات والانتقالات والوصول |

الوثيقتين دول مؤرخين 2026-11-14 وبيشاوروا على المسار القديم `modules/authz/`. أرقام الأسطر مش مكتوبة
هنا عمداً لأنها بتتغير مع كل تعديل؛ المرجع هو اسم الملف واسم الدالة.

## 2. النظام ده إيه، وإيه اللي مش جواه

AXOR منصة SaaS متعددة الشركات (multi-tenant) لإدارة الأنظمة والاشتراكات، والواجهة عربي أولاً.
الشركة بتسجّل، بتختار نظام وباقة، بتبدأ تجربة، وبتدير أعضاءها واشتراكاتها. فريق المنصة بيدير الكتالوج
والشركات والاشتراكات ومحتوى الموقع وبيقرا سجل التدقيق.

اللي **مش** موجود في المستودع ده:

- **STARK و CAPRINA نفسهم.** المستودع فيه المنصة بس. النظام هنا صف في جدول `products` وباقات تحته،
  ومفيش كود شحن ولا كود نشاط تجاري، ومفيش أي تكامل مع نظام خارجي.
- **الدفع.** مفيش بوابة دفع ولا فواتير. حالة `past_due` موجودة في جدول الانتقالات
  (`backend/src/domain/subscription-state.ts`) ومفيش حاجة بتنتجها.
- **نشر حقيقي.** ملفات `infra/deployment/` مقترحة وما اتشغلتش على سيرفر
  (شوف `infra/deployment/README.md`).
- **بريد حقيقي.** روابط استعادة كلمة السر وتأكيد البريد مبنية (ADR-0033)، لكن الناقل الوحيد الموجود
  بيطبع الرابط في الطرفية (`createConsoleMailer` في `backend/src/server.ts`) ومقفول في الإنتاج.

```mermaid
flowchart LR
    owner["Company user: owner, admin, member, read_only"]
    staff["Platform staff: owner, admin, support"]
    visitor["Visitor"]
    axor["AXOR platform (this repository)"]
    products["STARK / CAPRINA (not in this repository)"]
    pay["Payment provider (not implemented)"]
    mail["Mail provider (not implemented)"]
    visitor -->|"public site, plans, register"| axor
    owner -->|"trials, subscriptions, members"| axor
    staff -->|"catalog, companies, audit, site content"| axor
    axor -.->|"no integration yet, see section 8"| products
    axor -.->|"none"| pay
    axor -.->|"console only, in development"| mail
```

الخطوط المنقطة معناها «مش مبني».

## 3. المكونات والنشر المقترح

المستودع pnpm workspace فيه:

| المجلد | المحتوى |
|---|---|
| `frontend/` | React و TypeScript و Vite. التنقل بالـ hash من غير مكتبة routing |
| `backend/` | Fastify و Zod و Drizzle فوق MariaDB. كل المسارات تحت `/api/v1` |
| `packages/contracts/` | `@axor/contracts`: أنواع بس لأشكال الردود المشتركة، من غير كود بيشتغل (7.5) |
| `e2e/` | رحلات متصفح (`e2e/journeys.test.mjs`) |
| `infra/deployment/` | ملفات نشر مقترحة: nginx و Docker و systemd. **ما اتشغلتش** |
| `docs/` | الـ ADRs والـ runbooks والوثائق دي |

الرسم ده هو النشر **المقترح** في `infra/deployment/`. ما اتشغلش على سيرفر حقيقي ولا ورا موزّع أحمال
حقيقي. اللي اتجرب فعلاً من تعدد النسخ والأعطال مكتوب في ADR-0040 و ADR-0043 و ADR-0044.

```mermaid
flowchart TB
    browser["Browser: React app, access token in memory, refresh token in HttpOnly cookie"]
    subgraph proposed["Proposed deployment, never run on a real server"]
        nginx["nginx: TLS, static files, load balancing"]
        api1["API instance 1 (Fastify)"]
        api2["API instance N (Fastify)"]
        db[("MariaDB")]
    end
    browser -->|"HTTPS"| nginx
    nginx -->|"/api/v1"| api1
    nginx -->|"/api/v1"| api2
    api1 --> db
    api2 --> db
```

حاجات لازم تتعرف عن النسخة الواحدة من الـ API (كلها من `backend/src/server.ts` و
`backend/src/app.ts`):

- **نقطة تركيب واحدة.** `server.ts` بيقرا الإعدادات (`loadEnv`)، بيفتح القاعدة، بيبني الـ repositories
  وخدمة المصادقة، وبيمررهم لـ `buildApp(env, deps)`. مفيش singletons مخفية.
- **المهام الدورية جوه نفس العملية.** خمس مهام في `server.ts`: انتهاء الاشتراكات، تنضيف جلسات الـ
  refresh، تنضيف مفاتيح idempotency، تنضيف روابط البريد، وتنضيف العدادات المشتركة. كل مهمة بتاخد
  «إيجار» من جدول `job_leases`، فنسخة واحدة بس بتنفذ الدورة (ADR-0040).
- **الحالة المشتركة.** `SHARED_STATE=database` بيخلّي عدادات محاولات الدخول وحد المعدّل لمسارات
  المصادقة في جدول `shared_counters`. حد المعدّل للمسارات التانية والكاش العام لسه في ذاكرة كل نسخة
  (ADR-0040 و ADR-0042 و ADR-0044).
- **الرفض تحت الضغط والإغلاق الهادي** في ADR-0041، وسلوك النظام لما القاعدة تقع في ADR-0043.

## 4. طبقات الخادم واتجاه الاعتماد

```
backend/src/
├── config/     # قراءة متغيرات البيئة والتحقق منها. ما بيستوردش أي حاجة داخلية
├── common/     # AppError، الردود الموحدة، المعرّفات، الكاش العام، الرفض تحت الضغط، keyed-serial
├── domain/     # قواعد نقية: مين المتصل، يقدر يعمل إيه، وحالة الاشتراك (جديدة في الجولة الرابعة)
├── database/   # schema و migrations و repositories
├── modules/    # المسارات حسب الخاصية: auth, catalog, subscriptions, members, admin, site, health
├── app.ts      # buildApp: الإضافات، الخطافات، معالج الأخطاء، تسجيل المسارات
└── server.ts   # نقطة التركيب، المهام الدورية، الإغلاق
```

السهم معناه «بيستورد من». ده الاتجاه المسموح، و `backend/src/architecture.test.ts` بيفشّل الاختبارات
لو اتكسر:

```mermaid
flowchart TD
    server["server.ts: composition root, jobs, shutdown"]
    app["app.ts: buildApp"]
    modules["modules/: routes, auth.service, idempotency, site content"]
    database["database/: repositories, schema, migrations, client"]
    domain["domain/: pure rules, no drizzle, no mysql2, no fastify"]
    common["common/: errors, response, id, cache, load shedding"]
    config["config/: env"]
    server --> app
    server --> modules
    server --> database
    server --> config
    app --> modules
    app --> common
    modules --> database
    modules --> domain
    modules --> common
    database --> domain
    database --> common
    database --> config
    domain --> common
    domain -->|"schema types only"| database
```

القواعد بالظبط زي ما الاختبار كاتبها:

1. `common/` ما بيستوردش غير من `common/`.
2. `config/` ما بيستوردش أي ملف داخلي.
3. `domain/` بيستورد من نفسه ومن `common/` ومن `database/schema/` بس، وممنوع فيه `drizzle-orm` أو
   `mysql2` أو `fastify`.
4. `database/` بيستورد من `database` و `domain` و `common` و `config` بس. يعني **ما بيستوردش من
   `modules/` خالص**. مراجعة الجولة الرابعة لقت إنه كان بيعمل كده في 9 مواضع.
5. `modules/` ما بيستوردش `app.ts` ولا `server.ts`.
6. ملفات `*.routes.ts` ما بتلمسش القاعدة مباشرة: من غير `drizzle-orm`، من غير
   `select/insert/update/delete/execute/transaction`، ومن غير `database/client`.

### 4.1 طبقة `domain/`

| الملف | فيه إيه |
|---|---|
| `principal.ts` | `Principal`: المتصل المصادَق (مستخدم شركة أو موظف منصة). بيتبني من صف المستخدم بس |
| `tenant-scope.ts` | `TenantScope` المختوم و `requireTenantScope(principal)` |
| `platform-scope.ts` | `PlatformScope` المختوم و `requirePlatformScope(principal, permission, requestId?)` |
| `permissions.ts` | جدول الأدوار والصلاحيات و `authorize` |
| `subscription-state.ts` | جدول انتقالات الاشتراك و `isEntitled` |
| `entitlements.ts` | حد المقاعد: `resolveUserSeatLimit` و `hasFreeSeat` |
| `member-policy.ts` | مين يقدر يغيّر مين جوه الشركة |
| `throttle.ts` | واجهة `Throttle` المشتركة بين تنفيذ الذاكرة وتنفيذ القاعدة |

المسارات القديمة (`modules/authz/permissions.ts` و `principal.ts` و `tenant-scope.ts`، و
`modules/members/member-policy.ts`، و `modules/subscriptions/entitlements.ts` و
`subscription-state.ts`) بقت ملفات بتعيد التصدير من `domain/` وبس، عشان الـ imports القديمة تفضل
شغالة. بعض ملفات المسارات والاختبارات لسه بتستورد من المسار القديم.

### 4.2 شكل المسار الواحد

`*.routes.ts` بيعمل بالترتيب: `authenticate` (preHandler)، بعدين بناء النطاق (`requireTenantScope` مع
`authorize`، أو `requirePlatformScope`)، بعدين `parseInput` بمخطط Zod صارم، بعدين نداء واحد على الـ
repository، بعدين `ok(...)`. الـ repository هو اللي بيملك المعاملة: التغيير وصف التدقيق في معاملة
واحدة، وبينده القواعد النقية من `domain/`.

استثناءات صريحة عن الشكل ده، لسه موجودة:

- `modules/auth/auth.service.ts` هي الخدمة الوحيدة، وبتكتب استعلامات بنفسها على جداول المستخدمين
  والجلسات من غير ما تعدّي على `database/repositories/` (الخطر B4 في القسم 9).
- قاعدة «أكّد كلمة السر قبل التعليق» عايشة في المسار `modules/admin/tenants-admin.routes.ts` مش في
  الـ repository (الخطر A7).
- `modules/admin/site-admin.routes.ts` بيستورد `HOME_KEY` و `pageParams` من ملف مسارات تاني
  (`modules/site/site.routes.ts`).
- مجلد `modules/admin/` متقسم حسب الجمهور والباقي حسب الخاصية، فكل خاصية متوزعة على مجلدين
  (مثلاً `subscriptions/` و `admin/subscriptions-admin.routes.ts`).

## 5. تلات رحلات خطوة بخطوة

### 5.1 التسجيل وبعده بدء تجربة

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant R as auth.routes
    participant S as auth.service
    participant SR as subscriptions.routes
    participant Repo as subscriptions.repository
    participant DB as MariaDB
    B->>R: POST /api/v1/auth/register
    R->>R: requireTrustedOrigin, parseInput
    R->>S: register(body, ctx)
    S->>S: password policy, throttle, hash password
    S->>DB: one transaction, insert tenants and users (owner)
    S->>DB: audit tenant.registered, after the transaction, best effort
    S->>DB: insert refresh_sessions (new family)
    R-->>B: 201, access token in body, refresh token in HttpOnly cookie
    B->>SR: POST /api/v1/subscriptions/trial with Bearer access token
    SR->>S: authenticate (verify JWT, reload user and company status)
    SR->>SR: requireTenantScope, authorize subscription manage, parseInput
    SR->>Repo: startTrial(scope, body, requestId)
    Repo->>DB: one transaction, assertTenantActive, claim, subscription, event, audit
    Repo-->>SR: TenantSubscriptionView
    SR-->>B: 201
```

- الشركة عمرها ما بتيجي من الطلب: `startTrial` بياخد `TenantScope` متبني من المستخدم المصادَق.
- التجربة التانية لنفس الشركة أو لنفس البريد على نفس النظام بتترفض بمفاتيح فريدة في `trial_claims`.
- تدقيق التسجيل بيتكتب **بعد** المعاملة، مش جواها (الخطر B3). تدقيق التجربة جوه المعاملة.

### 5.2 الدخول وتجديد الجلسة (مع قفل التبويبات)

```mermaid
sequenceDiagram
    autonumber
    participant T1 as Tab 1
    participant T2 as Tab 2
    participant L as Web Lock axor-auth-refresh
    participant API as auth.routes and auth.service
    participant DB as MariaDB
    T1->>API: POST /auth/login
    API->>API: keyed-serial, one password check per account at a time
    API->>DB: throttle check, load user, verify password, open session
    API-->>T1: access token and refresh cookie
    Note over T1,T2: later the access token expires in both tabs
    T1->>L: request lock
    T2->>L: request lock, waits
    L-->>T1: granted
    T1->>API: POST /auth/refresh with cookie A
    API->>DB: rotate, lock row by token hash, insert successor, revoke old
    API-->>T1: new access token and cookie B
    T1->>L: release
    L-->>T2: granted
    T2->>API: POST /auth/refresh with cookie B, the one the browser holds now
    API->>DB: rotate again
    API-->>T2: new access token and cookie C
```

- **على الخادم:** التوكن بيتبدل مع كل استخدام. لو نفس التوكن اتقدّم مرتين، الخادم بيعتبرها إعادة استخدام
  لتوكن مسروق وبيقفل عيلة الجلسة كلها (`refresh-sessions.repository.ts`، الدالة `rotate`). ده مقصود
  (ADR-0004) وما اتغيرش.
- **المشكلة اللي اتأكدت:** تبويبين التوكن بتاعهم خلص مع بعض بيبعتوا نفس الكوكي في نفس اللحظة، فواحد
  ياخد 200 والتاني 401 والعيلة كلها تتقفل. ده متعاد باختبار خادم في
  `backend/src/modules/auth/auth.integration.test.ts` (طلبين بنفس التوكن في نفس اللحظة) وفي
  `backend/src/test/concurrency.integration.test.ts` (عشر طلبات).
- **الإصلاح في العميل:** `frontend/src/api/client.ts` بيمسك قفل Web Locks باسم `axor-auth-refresh`
  قبل ما يبعت التجديد، فالتبويب التاني بيستنى وبعدين يبعت الكوكي الجديد. متصفح من غير Web Locks بيكمل
  بالسلوك القديم. وجوه التبويب الواحد فيه وعد واحد مشترك (`refreshing`).
- **إعادة محاولة التجديد:** مرتين بالكتير، وفي حالة واحدة بس: 503 ومعاه `Retry-After` قصير. انقطاع
  الشبكة أو 504 لأ، لأن التوكن ممكن يكون اتبدل والرد ضاع.
- **الاختبار:** باختبارات وحدة بتحاكي `navigator.locks` (`frontend/src/api/client.test.ts`)، ومن 2026-12-23
  بتبويبين حقيقيين في Chrome بيجددوا في نفس اللحظة (`e2e/journeys.test.mjs`، رحلة «two tabs»).
- **حساب تاني من تبويب تاني (2026-12-23):** الكوكي مشترك، فلو مستخدم تاني دخل من تبويب، التجديد في التبويب
  القديم بيرجّع جلسة التاني. الطلب ساعتها **ما بيتعادش** (اتكتب باسم الأول)، واللوحة بتبدأ من الأول باسم صاحب
  الجلسة. والدخول والخروج بيتبلّغوا للتبويبات التانية برسالة `BroadcastChannel` فاضية، وكل تبويب بيسأل الخادم بنفسه.
- **الجلسة خلصت على شاشة لوحة:** شاشة الدخول بتظهر في نفس العنوان، وبعد الدخول الشخص بيرجع لنفس الصفحة
  (كانت بتعرض 404).
- **`keyed-serial`:** فحص كلمة السر لنفس الحساب بيمشي واحد واحد جوه العملية
  (`backend/src/common/keyed-serial.ts`)، عشان موجة طلبات متوازية ما تقراش العدّاد كلها قبل ما حد
  يكتبه. ده لكل عملية لوحدها: مع N نسخ، الزيادة عن الحد بالكتير محاولة واحدة لكل نسخة زيادة.

### 5.3 موظف منصة بيعلّق شركة (مع تأكيد كلمة السر)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (staff)
    participant R as tenants-admin.routes
    participant S as auth.service
    participant Repo as tenants-admin.repository
    participant DB as MariaDB
    B->>R: POST /api/v1/admin/tenants/:id/suspend with reason and currentPassword
    R->>S: authenticate
    R->>R: requirePlatformScope with platform tenants manage
    R->>R: parseInput params and body
    R->>S: confirmPassword(actorUserId, currentPassword, tenant.suspend)
    alt wrong password
        S->>DB: record failure, audit auth.step_up_failed
        S-->>B: 400 INVALID_CURRENT_PASSWORD
    else correct password
        R->>Repo: suspend(scope, id, reason)
        Repo->>DB: one transaction, lock company row, check active, set suspended, audit
        Repo-->>R: AdminTenantView
        R-->>B: 200
    end
```

- `requirePlatformScope` بيرد 401 لو مفيش متصل، و 403 لمستخدم شركة أو لدور من غير الصلاحية.
- بعد التعليق، أي طلب جديد من مستخدمي الشركة بيفشل في المصادقة. والكتابة اللي كانت ماشية لحظتها يا
  تترفض يا التعليق يستناها، لأن كتابات الشركة بتاخد قفل مشترك على صف الشركة
  (`assertTenantActive` في `database/repositories/tenant-guard.ts`، ADR-0041).
- الجلسات ما بتتمسحش، فإعادة التفعيل بترجّع الوصول.

## 6. نموذج البيانات

`backend/src/database/schema/` فيه 16 تعريف جدول. الرسم ده للجداول الأساسية، وجداول البنية التحتية
في الجدول اللي تحته.

```mermaid
erDiagram
    tenants ||--o{ users : "tenant_id, nullable"
    tenants ||--o{ subscriptions : "tenant_id"
    tenants ||--o{ subscription_events : "tenant_id"
    tenants ||--o{ trial_claims : "tenant_id"
    users ||--o{ refresh_sessions : "user_id"
    users ||--o{ auth_tokens : "user_id"
    products ||--o{ business_activities : "product_id"
    products ||--o{ plans : "product_id"
    products ||--o{ subscriptions : "product_id"
    products ||--o{ trial_claims : "product_id"
    business_activities |o--o{ plans : "activity_id, nullable"
    plans ||--o{ plan_versions : "plan_id"
    plans ||--o{ subscriptions : "plan_id"
    plan_versions |o--o{ subscriptions : "pinned_plan_version_id, nullable"
    subscriptions ||--o{ subscription_events : "subscription_id"
    tenants {
        char id PK
        varchar name
        varchar status
    }
    users {
        char id PK
        varchar email UK
        char tenant_id FK
        varchar tenant_role
        varchar platform_role
        varchar status
    }
    subscriptions {
        char id PK
        char tenant_id FK
        char product_id FK
        char plan_id FK
        varchar status
    }
    plan_versions {
        char id PK
        char plan_id FK
        int version
        bigint price_minor
        json limits
        json features
    }
    audit_logs {
        char id PK
        char actor_user_id
        char tenant_id
        varchar action
        json metadata
    }
```

| الجدول | ملك شركة؟ | ملاحظات |
|---|---|---|
| `tenants` | الشركة نفسها | `status`: `active` أو `suspended` أو `closed` |
| `users` | أيوه لو `tenant_id` موجود | البريد فريد على النظام كله. CHECK: يا شركة ودور شركة، يا دور منصة |
| `refresh_sessions` | عن طريق المستخدم | من غير عمود `tenant_id`. `family_id` و `token_hash` فريد |
| `auth_tokens` | عن طريق المستخدم | روابط استعادة كلمة السر وتأكيد البريد |
| `products`، `business_activities`، `plans`، `plan_versions` | لأ (كتالوج المنصة) | `limits` و `features` JSON حر |
| `subscriptions` | أيوه | فريد لكل (شركة، نظام). `pinned_plan_version_id` بيتقري ومفيش مسار بيكتبه |
| `subscription_events` | أيوه | إدراج بس، ومفيش كود إنتاج بيقراه |
| `trial_claims` | أيوه | فريد لكل (نظام، بريد) ولكل (نظام، شركة). مفيش كود إنتاج بيقراه |
| `audit_logs` | مختلط | من غير FKs عمداً. `tenant_id` و `actor_user_id` ممكن يبقوا null |
| `site_settings` | لأ | محتوى الموقع، بعمود `version` |
| `idempotency_keys` | لأ | لكل موظف منصة، ومستخدم في مسارين بس |
| `shared_counters`، `job_leases` | لأ (بنية تحتية) | ADR-0040 |

القواعد العامة: المعرّفات UUIDv7؛ الأوقات UTC (ADR-0032)؛ الحالات `varchar` ونوعها في TypeScript من
`schema/enums.ts`؛ الـ migrations للأمام بس وبـ checksums (الملفات من `0000` لحد `0013`، ADR-0009)؛
قواعد الـ null في ADR-0038.

## 7. عزل بيانات الشركات زي ما هو مبني

قاعدة واحدة مشتركة وعمود `tenant_id`، والفرض في التطبيق لأن MariaDB مفيهاش Row-Level Security
(ADR-0003). بعد الجولة الرابعة العزل واقف على الحاجات دي (ADR-0045):

### 7.1 النطاقين المختومين

- **`TenantScope`** (`domain/tenant-scope.ts`): إثبات إن الطلب شغال جوه شركة واحدة. الطريقة الوحيدة
  لبناءه `requireTenantScope(principal)`، وموظف المنصة بياخد 403. فيه `tenantId` و `actorUserId`.
- **`PlatformScope`** (`domain/platform-scope.ts`): إثبات إن الطلب من موظف منصة معاه صلاحية معينة.
  الطريقة الوحيدة `requirePlatformScope(principal, permission, requestId?)`. النوع القديم
  `AdminContext` بقى اسم تاني لـ `PlatformScope` (في `catalog-admin.repository.ts`).
- الاتنين «مختومين» بـ `unique symbol`، فكائن عادي من الطلب ما ينفعش يتمرر مكانهم. و `Principal` نفسه
  بيتبني من صف المستخدم في القاعدة بس.
- دوال الشركة في `members.repository.ts` و `subscriptions.repository.ts` بتاخد `TenantScope`. دوال
  الموظفين اللي بتغيّر (`adminActivate` و `adminCancel` و `adminExtendTrial`، الكتالوج، محتوى الموقع،
  تعليق الشركات وإعادة تفعيلها) بتاخد `PlatformScope`.
- ملفات `modules/admin/*.routes.ts` الستة كلها بتبني السياق بـ `requirePlatformScope`.

### 7.2 المنافذ (ports)

`createSubscriptionsRepository` لسه بيرجّع كائن واحد فيه دوال الشركة ودوال الموظفين، و `app.ts` لسه
بيمرر نفس الكائن للمسارين. الفصل **بالنوع**:

- `TenantSubscriptionsPort` = `listForTenant` و `startTrial` و `cancelForTenant`. ده نوع الباراميتر في
  `modules/subscriptions/subscriptions.routes.ts`، فدوال `admin*` و `expireDue` مش باينة هناك أصلاً.
- `AdminSubscriptionsPort` = `adminList` و `adminActivate` و `adminCancel` و `adminExtendTrial`. ده نوع
  الباراميتر في `modules/admin/subscriptions-admin.routes.ts`.

### 7.3 الحراس الساكنة

`backend/src/architecture.test.ts` فيه 14 اختبار بيقروا الكود كنص، فبيشتغلوا من غير قاعدة بيانات:

| المجموعة | بتحرس إيه |
|---|---|
| الطبقات (6) | قواعد القسم 4، وإن ملفات المسارات ما بتلمسش القاعدة |
| فلتر الشركة (4) | الجمل على جداول الشركات، وإن مفيش مسار بياخد رقم شركة من الطلب |
| الموظفين والشركات (4) | الفصل بين السطحين، مكان الـ cast بتاع كل ختم، وكاتبين صفوف التدقيق |

تفاصيل أهم الحراس:

- **فلتر الشركة:** كل `.from` أو `.update` أو `.delete` أو `.insert` على `users` و `subscriptions` و
  `subscriptionEvents` و `trialClaims` و `auditLogs` لازم الجملة يبقى فيها `scope.tenantId`، أو الملف
  يبقى في القايمة المراجَعة `UNSCOPED_REVIEWED` بعدد محدد وسبب مكتوب.
- **بيقفل على الفشل:** جملة جديدة من غير `scope.tenantId` في أي ملف، حتى ملف مش في القايمة، بتفشّل
  الاختبار لحد ما حد يراجعها ويزوّد العدد بإيده. القايمة فيها وقت الكتابة 14 جملة في
  `subscriptions.repository.ts` (دوال مساعدة مشتركة، كاتبين الأحداث والتدقيق، مهمة الانتهاء، ودوال
  `admin*`) و 8 في `auth.service.ts` (الحساب نفسه)، والباقي في ملفات الموظفين.
  `members.repository.ts` عدده صفر.
- **رقم الشركة من الطلب:** ممنوع في أي ملف مسارات، باستثناء واحد مراجَع: فلتر سجل التدقيق للموظفين في
  `modules/admin/audit-admin.routes.ts`.
- **السطحين:** مسارات الشركة ما تقدرش تسمّي دالة `admin*` ولا `expireDue` ولا `PlatformScope`؛ مسارات
  الموظفين بتبني السياق بـ `requirePlatformScope` بس.
- **الختم:** الـ cast لـ `TenantScope` موجود في `domain/tenant-scope.ts` بس، ولـ `PlatformScope` في
  `domain/platform-scope.ts` بس.
- **التدقيق:** `insert(auditLogs)` موجود في سبع ملفات معروفة بالاسم بس، وكل واحد فيهم بينده
  `assertSafeMetadata`.

### 7.4 اختبار العزل على قاعدة حقيقية

`backend/src/database/tenant-isolation.integration.test.ts` بقى بيغطي كمان الـ repositories اللي
المسارات بتستخدمها فعلاً (`createMembersRepository` و `createSubscriptionsRepository`) بشركتين في
نفس القاعدة. الأصناف القديمة (`TenantUsersRepository` و `TenantSubscriptionsRepository`) لسه موجودة
ولسه متغطية في نفس الملف، ومفيش مسار إنتاج بيستخدمها.

كمان `lockTarget` في `members.repository.ts` بقى بيقفل المستخدم اللي بينفّذ مع المستخدم الهدف
(مترتبين بالمعرّف) وبيعيد فحصه جوه المعاملة: لو اتعطل أو مش موجود 401، ولو دوره اتغير 403. الاختبار
في `backend/src/modules/members/members.integration.test.ts`.

### 7.5 العقد المشترك `@axor/contracts`

`packages/contracts/src/index.ts` فيه 17 نوع متصدّر، كلهم `export type` أو `export interface`:

- حالات وأدوار: `TenantStatus` و `TenantRole` و `MemberStatus` و `SubscriptionStatus` و `BillingPeriod`.
- `PlanLimits` و `PlanFeatures`.
- أشكال ردود: `AdminTenant` و `Member` و `MembersUsage` و `AdminSubscription` و `CompanyPlanTerms` و
  `CompanySubscription` و `AuditEntry` و `StatusCounts` و `PlatformOverview`.
- `ApiErrorBody`.

إزاي بيتستخدم:

- **الواجهة:** في `frontend/src/api/` الملفات `tenants.ts` و `members.ts` و `overview.ts` و `audit.ts`
  و `subscriptions.ts` و `company.ts` بتعيد التصدير منه بدل ما تعرّف أشكالها.
- **الخادم:** `backend/src/contracts.test.ts` بيثبت وقت فحص الأنواع إن ست أشكال رد وخمس اتحادات هي
  بالظبط شكل الـ repository بعد JSON (التاريخ بيبقى نص). تغيير حقل في ناحية واحدة بيفشّل فحص الأنواع.
- **من غير تمن وقت التشغيل:** الحزمة devDependency في الناحيتين ومفيهاش كود بيشتغل. في الخادم بتتستورد
  من ملف الاختبار بس، وملفات الاختبار بره الـ build.

اللي **لسه متكتب بالإيد في الواجهة**:

- أشكال كتالوج الأدمن (`frontend/src/api/catalog.ts`).
- الكتالوج العام: `PublicProduct` و `PublicActivity` و `PublicPlan` في `company.ts`.
- محتوى الموقع (`site.ts`).
- الجلسة والحساب: `SessionUser` و `Session` في `client.ts`، و `ActiveSession` في `account.ts`.

وكمان `MembersUsage` و `ApiErrorBody` موجودين في الحزمة من غير إثبات ليهم في `contracts.test.ts`، و
`ApiErrorBody` مش مستخدم في أي ملف لسه.

### 7.6 الحارس ما بيثبتش إيه

- **هو نصّي.** بيتأكد إن `scope.tenantId` موجودة في الجملة، مش إنها في المكان الصح. جملة فيها الشرط
  جوه `or(...)` غلط هتعدّي.
- **بأسماء الجداول الخمسة دي بس.** جدول جديد فيه `tenant_id` لازم يتضاف لـ `TENANT_TABLES` بالإيد،
  وجدول مستورد باسم تاني مش هيتشاف.
- **الاستعلام المكتوب بـ `tx.execute(sql...)` مش متشاف** (زي اللي في `tenant-guard.ts`). ده بيحرسه
  `sql-safety.test.ts` من ناحية الحقن بس.
- **`refresh_sessions` و `auth_tokens` مفيهمش `tenant_id`**، فالحارس ما بيغطيهمش. أمانهم جاي من إن
  المفتاح رقم المستخدم نفسه أو hash التوكن.
- **الدوال اللي بتاخد رقم شركة خام:** الحارس بيتأكد من اتنين بالاسم (`loadTenantSubscriptionViews` و
  `assertTenantActive`). دالة مساعدة جديدة من النوع ده مش هتتشاف.
- **مفيش حاجة بتجبر كتابة جديدة للشركة تنده `assertTenantActive`.**
- **الفصل بين دوال الشركة ودوال الموظفين بالنوع وبالنص.** الكائن وقت التشغيل لسه فيه الدوال كلها،
  و cast بـ `as any` مش هيتمسك.
- **القايمة المراجَعة بتعدّ، مش بتفهم.** لو حد بدّل جملة مراجَعة بجملة تانية غير آمنة في نفس الملف،
  العدد هيفضل زي ما هو.
- **مجلد `scripts/` بره الحارس.**
- الحارس مش بديل عن اختبار بشركتين لكل خاصية جديدة. هو بيمسك النسيان، مش الغلط المنطقي.

## 8. نظام جديد يركب إزاي من غير ما يلمس القلب (اقتراح)

> **كل اللي في القسم ده اقتراح.** مفيش منه حاجة مبنية، وفيه قرارين مفتوحين لصاحب المشروع.

اللي جاهز فعلاً:

- النظام صف في `products`، والباقات والنسخ تحته، والاشتراك فريد لكل (شركة، نظام). إضافة CAPRINA
  ككتالوج إدخال بيانات من `/admin/catalog`. مراجعة الجولة الرابعة ما لقتش منطق في الخادم بيتفرع على
  كود نظام.
- `isEntitled` (`domain/subscription-state.ts`) بتجاوب «الاشتراك ده بيدّي وصول دلوقتي؟» على صف واحد.

اللي ناقص:

1. **مفيش منفذ استحقاق.** مفيش مسار ولا واجهة نظام خارجي يسأل بيها «الشركة دي ليها حق تستخدم النظام
   ده دلوقتي، وبأي حدود؟».
2. **مفتاح حد واحد الكود يعرفه:** `USERS_LIMIT_KEY = 'users'` في `domain/entitlements.ts`.
3. **مفاتيح الحدود والخصائص من غير سجل.** غلطة كتابة في فورم الأدمن بتعمل حد محدش بيفرضه.
4. **مفيش مصادقة بين خدمتين، ولا أحداث خارجة.** `subscription_events` بيتكتب ومحدش بيقراه.

الشكل المقترح:

```mermaid
flowchart LR
    stark["STARK backend, outside this repository"]
    caprina["CAPRINA backend, outside this repository"]
    subgraph core["AXOR core"]
        ent["Proposed: GET /api/v1/entitlements/:productCode"]
        reader["Proposed: EntitlementReader over loadTenantSubscriptionViews"]
        rules["Existing: domain/ isEntitled and limits"]
    end
    stark -.->|"how it authenticates is open decision 1"| ent
    caprina -.->|"same"| ent
    ent -.-> reader
    reader -.-> rules
```

- **اقتراح:** وحدة `modules/entitlements/` بواجهة `EntitlementReader` فوق
  `loadTenantSubscriptionViews`، ومسار `GET /api/v1/entitlements/:productCode` لمستخدم الشركة الداخل
  (بصلاحية `subscription:read`)، يرجّع: مستحق ولا لأ، الحالة، نهاية الفترة، الحدود، والخصائص.
- **اقتراح:** سجل لمفاتيح الحدود في `packages/contracts` (المفتاح، وهل هو على مستوى المنصة ولا نظام
  معين)، ومخطط الأدمن يقبل المفاتيح المسجلة بس.
- النظام الجديد يبقى backend لوحده بيسأل المنفذ ده. القلب ما يتغيرش في الـ schema ولا في المسارات
  الموجودة.

القرارات المفتوحة:

| # | القرار | ليه مهم |
|---|---|---|
| 1 | **مسار الاستحقاق ومصادقته.** النظام يبعت access token بتاع المستخدم، ولا يتحقق من نفس الـ JWT بنفسه، ولا يبقى له توكن خدمة؟ والحدود يفرضها AXOR ولا النظام نفسه؟ | بيحدد شكل المسار، وهل محتاجين اتجاه «تبليغ استخدام» من النظام لـ AXOR. ده مش موجود بأي شكل النهارده |
| 2 | **حد المقاعد على كل الأنظمة ولا لكل نظام؟** `resolveUserSeatLimit` النهارده بياخد أكرم حد `users` من **كل** اشتراكات الشركة المستحقة | مع نظامين، باقة كبيرة على نظام هترفع حد الأعضاء للشركة كلها حتى لو باقة النظام التاني صغيرة. لازم يتحسم قبل ما النظام التاني ينزل |

## 9. المخاطر مترتبة

الأرقام (A1، B1، ...) والخطورة من مراجعة الجولة الرابعة. «اتصلح» معناه إن الكود والاختبار موجودين في
الملفات المذكورة. «اقتراح مفتوح» معناه إن مفيش حاجة اتبنت.

### 9.1 اللي اتعمل في الجولة الرابعة

| # | الخطر | الخطورة | الحالة | فين |
|---|---|---|---|---|
| A1 | فلتر الشركة كان مكتوب بالإيد في كل جملة، ومفيش حارس لو اتنسى | عالية | اتصلح بحارس ساكن بيقفل على الفشل. حدوده في 7.6 | `backend/src/architecture.test.ts` |
| A2 | دوال الموظفين (`admin*`) كانت متاحة لمسارات الشركة، و `AdminContext` كان كائن عادي | عالية | اتصلح: `PlatformScope` مختوم، و ports، وحارس نصي | `domain/platform-scope.ts`، `subscriptions.repository.ts` |
| A3 | اختبار العزل كان بيغطي أصناف مفيش مسار بيستخدمها | عالية | اتصلح: بقى بيغطي الـ repositories الفعلية. الأصناف القديمة لسه موجودة | `database/tenant-isolation.integration.test.ts` |
| B2 | تبويبين بيجددوا في نفس اللحظة بيخرّجوا بعض | عالية | اتصلح في العميل بـ Web Locks، ومتعاد على الخادم باختبار. **ما اتجربش بتبويبين حقيقيين** | `frontend/src/api/client.ts` |
| A4 | `database/` كان بيستورد من `modules/` | متوسطة | اتصلح: طبقة `domain/` وحارس اتجاه الـ import | `backend/src/domain/` |
| A12 | الوثيقة دي كانت قديمة | منخفضة | اتصلح بإعادة الكتابة دي | الملف ده |
| B1 | مفيش مصدر واحد لعقد الـ API | عالية | **جزئي:** 17 نوع مشتركين. الباقي لسه بالإيد (7.5)، ومفيش مخططات للردود | `packages/contracts/`، `backend/src/contracts.test.ts` |
| A5 | صف التدقيق بيتكتب بالإيد في كذا ملف | متوسطة | **جزئي:** حارس بيثبّت قايمة الملفات الكاتبة. كاتب واحد مشترك لسه اقتراح | `architecture.test.ts` |
| A6 | قالب المسارات ومخططات التحقق منسوخة في كل ملف | متوسطة | **جزئي:** بناء سياق الموظف بقى في مكان واحد. مخطط `uuid` لسه في 5 ملفات مسارات و `code` في 3 | `modules/**/*.routes.ts` |
| A8 | عطل لحظي وقت فتح الصفحة بيظهّر المستخدم كأنه خرج | متوسطة | **جزئي:** التجديد بيتعاد على 503 بـ `Retry-After` قصير. `AuthProvider` لسه بيحوّل أي فشل تاني لـ `anonymous` | `frontend/src/auth/AuthProvider.tsx` |

### 9.2 اقتراحات مفتوحة (مفيش منها حاجة مبنية)

| # | الخطر | الخطورة | الحالة | فين |
|---|---|---|---|---|
| B1 | باقي العقد: مخططات الطلبات خاصة بكل ملف مسارات ومش متصدّرة، والردود من غير مخطط، و `docs/api/routes.md` من غير أشكال | عالية | اقتراح مفتوح: مخططات Zod للردود و OpenAPI. محتاج قرار: التحقق من الردود وقت التشغيل ولا في الاختبارات بس | `modules/**/*.routes.ts` |
| B3 | أحداث المصادقة (تغيير كلمة السر، الاستعادة، تأكيد البريد، تعديل الاسم، التسجيل) بتتدقق **بعد** المعاملة، و `recordAudit` بيبلع الفشل. مقصود، لكنه عكس باقي الـ repositories | متوسطة | اقتراح مفتوح: جوه المعاملة للتغييرات اللي بتغيّر حالة، وبأفضل جهد للدخول والخروج. محتاج ADR لأنه بيعكس قرار | `modules/auth/auth.service.ts` |
| B4 | `auth.service.ts` خدمة و repository في نفس الوقت، وباقي الوحدات العكس (القواعد جوه الـ repository) | متوسطة | اقتراح مفتوح: استخراج `users.repository.ts` منه، وتوثيق نمط «الـ repository بيملك المعاملة»، وخدمة بس لما الحالة تعدّي على أكتر من repository | `modules/auth/auth.service.ts` |
| B5 | مفيش منفذ وقت التشغيل لنظام يسأل «الشركة دي مستحقة؟» | متوسطة | اقتراح مفتوح، ومعاه قرارين (القسم 8) | `domain/entitlements.ts` |
| B6 | المهام الدورية الخمسة متوصلة في ملف دخول الـ HTTP وفي نفس العملية | متوسطة | اقتراح مفتوح: عملية worker مستقلة. مش محتاج تغيير schema لأن المهام بتاخد إيجار. يستاهل لما مهمة تتقل، مش قبل كده | `backend/src/server.ts` |
| A7 | قاعدة تأكيد كلمة السر قبل التعليق عايشة في المسار، فأي منادي تاني لـ `suspend` هيعدّيها | متوسطة | اقتراح مفتوح: خدمة تملك «أكّد وبعدين علّق» | `modules/admin/tenants-admin.routes.ts` |
| B7 | الكاش العام وحد المعدّل العام لكل نسخة لوحدها | منخفضة | مقبول ومتوثق. التفاصيل واللي اتغير في ADR-0042 و ADR-0044 | `backend/src/app.ts` |
| B8 | `Idempotency-Key` على مسارين كتابة بس (نسخة باقة جديدة، وتمديد التجربة)، والرد المتخزن بيتكتب بعد معاملة الشغل | منخفضة | اقتراح مفتوح: توثيق قاعدة «أنهي كتابة محتاجة مفتاح» بدل ما المفاتيح تتحط في كل حتة | `modules/idempotency/idempotency.ts` |
| B9 | الواجهة بتعيد كتابة قواعد الخادم بالإيد (قواعد الأعضاء، انتقالات الاشتراك، مدققات المحتوى) | منخفضة | اقتراح مفتوح: مشاركة الثوابت والدوال النقية من `packages/contracts`. ده هيدخّل كود بيشتغل في الحزمة ومحتاج قرار build | `frontend/src/lib/member-rules.ts` |
| A9 | أكواد الأخطاء نصوص حرفية من غير قايمة واحدة، والواجهة بتبدّل على نفس النصوص، وبعض الردود بتتبني بره `AppError` | منخفضة | اقتراح مفتوح: `ERROR_CODES` في `common/errors.ts` وتصدير الاتحاد من `packages/contracts` | `backend/src/app.ts` |
| A10 | `Error` خام على مسار ممكن يوصله عميل (بريد الحساب مش متظبط، أو بريد متخزن مشوّه في بدء التجربة) | منخفضة | مفتوح. الرد 500 عام من غير تسريب | `modules/auth/auth.service.ts` |
| A11 | ست صلاحيات مفيش مسار بيستخدمها: `tenant:read` و `tenant:update` و `users:invite` و `audit:read` و `platform:users:read` و `platform:tenant-data:access`. و `pinned_plan_version_id` ما بيتكتبش. و `subscription_events` و `trial_claims` ما بيتقروش | منخفضة | اقتراح مفتوح: تتعلّم «محجوزة، مفيش مسار لسه» أو تتشال. اللي يقرا الجدول ممكن يفتكر إن دعوة الأعضاء وسجل تدقيق الشركة وتثبيت نسخة الباقة موجودين | `domain/permissions.ts` |
| A13 | قوايم مسارات الواجهة متكررة في أكتر من مكان | منخفضة | اقتراح مفتوح: جدول واحد يتشتق منه الباقي | `frontend/src/lib/routes.ts` |
| A14 | حالة القوايم المتقسمة صفحات منسوخة في أربع صفحات | منخفضة | اقتراح مفتوح: hook واحد `usePagedList` | صفحات الاشتراكات والتدقيق والشركات والأعضاء |

### 9.3 الجولة الخامسة والسادسة: الوحدات الجديدة والحراس عليها

الأقسام اللي فوق مكتوبة في الجولة الرابعة. اللي اتضاف بعدها:

| الوحدة | الملفات | بتعمل إيه |
|---|---|---|
| لوحة التحكم | `modules/admin/dashboard-admin.routes.ts`، `database/repositories/dashboard-admin.repository.ts` | المؤشرات، التجديدات، التقويم، التوقع، البحث السريع، ملف الشركة وأعضاؤها وأحداثها، التصدير CSV |
| قاعدة النافذة | `database/repositories/renewal-window.ts`، `domain/renewal.ts`، `domain/calendar.ts` | تعريف واحد لـ «خلال N يوم» وحساب الأيام بتوقيت المنصة (ADR-0047 و ADR-0054) |
| مؤشر الصحة | `domain/company-health.ts` | دالة نقية (ADR-0050) |
| موظفو المنصة | `modules/admin/platform-users-admin.routes.ts`، `database/repositories/platform-users-admin.repository.ts`، `domain/platform-staff-policy.ts` | إدارة الموظفين بتأكيد كلمة السر (ADR-0048) |
| ملف الشركة من ناحيتها | `modules/company/company.routes.ts`، `database/repositories/company-profile.repository.ts` | بيانات التواصل والعدّ التنازلي |
| التذكير بالتجديد | `modules/subscriptions/renewal-reminders.ts`، `database/repositories/renewal-reminders.repository.ts` | مهمة دورية بـ lease (ADR-0051) |
| الكاش القصير | `common/short-cache.ts` | 5 ثواني لقرايات اللوحة (ADR-0053) |

**نتيجة إعادة تشغيل الحراس في الجولة السادسة (2026-12-01):** `architecture.test.ts` (فلتر الشركة، اتجاه
الـ import، `PlatformScope`) و `contracts.test.ts` عدّوا على الكود الجديد من غير أي مخالفة ومن غير أي
تعديل. أشكال ردود الجولة الخامسة كلها في `packages/contracts` (57 تصدير بدل 17) و `frontend/src/api/dashboard.ts`
بيعيد تصديرها. اللي لسه متكتب بالإيد في الواجهة هو نفس قايمة 7.5 (كتالوج الأدمن، الكتالوج العام، محتوى
الموقع، `Session` و `ActiveSession`)، و `SessionUser` بقى موجود في الحزمة لكن `client.ts` لسه معرّفه لنفسه.

**اللي اتبنى في الجولة السادسة:** حارس عدد الاستعلامات لكل مسار (ADR-0056). ومن قايمة 9.2 ما اتبناش
حاجة: مفيش بند فيها بيدفع تمنه دلوقتي من غير مخاطرة (B1 و B4 و B6 تغييرات واسعة، والباقي منخفض).
A14 (hook واحد للترقيم) بقى له سبب إضافي: صفحة الاشتراكات لسه على `offset` والخادم بقى بيقبل `cursor`.

## 10. اللي ما اتراجعش أو ما اتأكدش

- **النشر.** `infra/deployment/` ما اتشغلش على سيرفر. HTTPS و staging ما اتجربوش.
- **`keyed-serial` مع أكتر من نسخة.** الحد «محاولة واحدة لكل نسخة زيادة» استنتاج من الكود ومكتوب في
  تعليق الملف، مش رقم مقاس.
- **الحراس نصّية** (7.6). مفيش تحليل للكود على مستوى الأنواع أو الـ AST.
- **اختبارات التكامل** اتقرت عناوينها واللي بتحرسه، مش كل assertion فيها. والوثيقة دي اتكتبت بقراءة
  الملفات من غير تشغيل أي اختبار.
- **الوثيقتين التانيين في المجلد** مؤرخين 2026-11-14 وما اتراجعوش في الجولة دي.
- **الواجهة:** تنسيق الصفحات والمكونات بره المراجعة دي. A10 و A13 منقولين من المراجعة زي ما هم.
- **STARK و CAPRINA والدفع:** مش في المستودع، فمفيش حاجة تتراجع.
- **التوافر والتحمل:** أرقامهم وحدودهم مش هنا. شوف ADR-0043 و ADR-0044.

## 11. الـ ADRs والوثائق المرتبطة

| الموضوع | المرجع |
|---|---|
| طبقة `domain/`، النطاقين، الحراس، العقد المشترك، قفل التبويبات | [ADR-0045](../adr/0045-domain-layer-scopes-guards-and-contracts.md) |
| التوافر | ADR-0043 |
| التحمل | ADR-0044 |
| الـ schema الأولي والصلاحيات والعزل | [ADR-0003](../adr/0003-initial-database-schema-and-permissions.md) |
| المصادقة والجلسات | [ADR-0004](../adr/0004-authentication-and-sessions.md) |
| التجارب والاشتراكات | [ADR-0007](../adr/0007-trials-and-subscriptions.md) |
| الأعضاء والأدوار وتعليق الشركة | [ADR-0011](../adr/0011-members-roles-and-company-suspension.md) |
| حد المستخدمين في الباقة | [ADR-0012](../adr/0012-plan-user-limit.md) |
| مفاتيح idempotency | [ADR-0026](../adr/0026-idempotency-keys.md) |
| الأوقات UTC | [ADR-0032](../adr/0032-session-time-zone-utc.md) |
| روابط البريد | [ADR-0033](../adr/0033-account-email-tokens.md) |
| تأكيد كلمة السر للأفعال الحساسة | [ADR-0034](../adr/0034-step-up-for-sensitive-admin-actions.md) |
| قواعد الـ null | [ADR-0038](../adr/0038-nullability-rules.md) |
| الحالة المشتركة لتعدد النسخ | [ADR-0040](../adr/0040-shared-state-for-multiple-instances.md) |
| الضغط العكسي والإغلاق الهادي | [ADR-0041](../adr/0041-backpressure-and-graceful-shutdown.md) |
| الكاش العام والترقيم بالمؤشر | [ADR-0042](../adr/0042-public-cache-and-keyset-paging.md) |
| جدول المسارات ومين يقدر ينده كل واحد | [docs/api/routes.md](../api/routes.md) |
| التشغيل والنسخ الاحتياطي والأعطال | [docs/runbooks/README.md](../runbooks/README.md) |
| ملفات النشر المقترحة | [infra/deployment/README.md](../../infra/deployment/README.md) |
| المراجعة الأمنية ونموذج التهديد | `docs/security/` |
| حارس عدد الاستعلامات وتغييرات الجولة السادسة | [ADR-0056](../adr/0056-query-count-guard-and-measured-query-changes.md) |
| مراجعة الأداء والتحمل | `docs/performance/` |
