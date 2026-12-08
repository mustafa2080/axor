# البنود المفتوحة في TASKS.md وسبب كل واحد (مراجعة 2026-11-29)

الملف ده نتيجة مراجعة كل بند كان مفتوح في `TASKS.md` وقت استلام المشروع (236 بند)، مقابل الكود والاختبارات.

- البنود المصنّفة `SATISFIED` اتقفل منها 38 في `TASKS.md` يوم 2026-11-29 بعد التحقق (ومعاهم بندين من `NOT_DONE_BUILDABLE` اتنفذوا: خط أساس الأداء واختبارات إمكانية الوصول).
  اللي فضل مفتوح من `SATISFIED`: L413 (جانب AXOR بس)، L498 (الخطة مكتوبة لكن ما اتجربتش)، L524 (القسم كله مستني موافقة المدير).
- `PARTIAL`: جزء منه موجود. السبب مكتوب جنب كل بند.
- `NEEDS_MANAGER`: قرار مدير، ما اتاخدش.
- `OUT_OF_REACH`: محتاج حاجة بره المستودع (STARK، دفع، استضافة، دومين، مراقبة حية).
- `PROCESS`: قاعدة شغل مش مهمة بتتقفل.

أرقام السطور (L..) هي أرقام `TASKS.md` وقت الاستلام (قبل إضافة قسم 23). النص الأصلي للمراجعة بالإنجليزي زي ما اتكتب:

---

# TASKS.md audit against the code (read-only)

Audited 2026-11-29 ~16:30-16:50 EET. Source: `TASKS.md` (236 open items) vs files in `backend/`, `frontend/`, `docs/`, `.github/`. Nothing was run (no install/build/test/git); verdicts rest on reading code and test files. Test results themselves were NOT re-confirmed here.

## Summary

| Verdict | Count |
|---|---|
| SATISFIED | 41 |
| PARTIAL | 88 |
| NOT_DONE_BUILDABLE | 11 |
| NEEDS_MANAGER | 29 |
| OUT_OF_REACH | 51 |
| PROCESS | 16 |
| **Total** | **236** |

## Read this first

- **SATISFIED means "code + test files exist for the whole sentence".** For UI items the tests are unit tests of the logic in `frontend/src/lib/` plus backend integration tests; there is no automated browser/component test, and the frontend is being redesigned right now. Re-check those in a browser before ticking.
- **Moving target during the audit.** `backend/src/modules/admin/tenants-admin.routes.ts`, its test, and `auth.service.ts` changed while I was reading: company suspension now requires `currentPassword` (step-up). The frontend does not send it yet (`grep currentPassword frontend/src` finds nothing), so the suspend dialog would get a 400 until it is wired. The code cites **ADR-0034**, and `frontend/scripts/visual-check.mjs` cites **ADR-0030**; neither file exists in `docs/adr/` (0030 and 0031 are missing from the numbering).
- **Stale notes in TASKS.md:** L283 (says no code for password reset; it is implemented), L334 (time-zone shift; fixed by ADR-0032), L451 (says catalog management is missing; it exists). `docs/designs/SITEMAP.md` also still lists password reset as "no code".
- Many design items in section 6 are PARTIAL only because the repo holds no repeatable evidence; `visual-check.mjs` needs an external Chromium and `playwright-core` and is not part of `pnpm check` or CI.
- Size: S = under about half a day, M = about 1-2 days, L = more.

## Items

Format: `L<line> | VERDICT | item text (first ~80 chars) | evidence or what is missing`


### 0. قواعد العمل ومعايير الإنجاز

- L9 | PROCESS | إنشاء هذا الملف باسم `TASKS.md` في جذر المستودع ومراجعته مع المدير قبل التنفيذ. | File exists at repo root and is the working plan. Manager review before execution is not evidenced in the repo. Followed in practice.
- L10 | PROCESS | تقسيم التنفيذ إلى مراحل صغيرة، وكل مهمة لها نتيجة قابلة للتحقق. | Followed: sections 17 (phases A-H) and dated progress log (L608+) with verifiable results per step.
- L11 | PROCESS | تحديث مربع المهمة إلى `[x]` بعد نجاح التنفيذ والاختبارات، مع إضافة رابط PR أو مل | Followed: 114 of the 115 ticked items carry an evidence note. No PR links (local repo only).
- L12 | PROCESS | عدم تعليم مهمة بأنها مكتملة إذا كانت الاختبارات فاشلة أو توجد ثغرة حرجة/عالية مف | Followed as far as visible: partially done items are kept `[ ]` with "لسه" notes (e.g. L279, L193).
- L13 | OUT_OF_REACH | استخدام Pull Requests ومراجعة التغييرات قبل الدمج في الفرع الرئيسي. | Needs a hosted repo with PR review. Only signs: `.github/workflows/ci.yml` runs on `pull_request`, `.github/dependabot.yml` opens PRs. Local repo is one branch.
- L14 | PROCESS | اعتماد Definition of Done موحد: كود منظم، اختبارات ناجحة، تحقق أمني، توثيق محدث، | No standalone DoD document; `pnpm check` (root `package.json`) enforces secret-scan+typecheck+lint+test+build. "Responsive" and "no critical log errors" are checked manually only. Partly followed.
- L17 | PROCESS | الاحتفاظ بسجل واضح لما تم إنجازه وما تبقى، وتحديث هذا الملف باستمرار. | Followed up to the last dated entry (2026-11-23); NOT followed for today's work: TASKS.md has no mention of ADR-0032/0033, sessions routes, step-up; notes on L283/L334/L451 are stale (see L499).

### 1.1 رحلة العميل الأساسية

- L22 | SATISFIED | دخول الصفحة الرئيسية العامة لمنصة AXOR. | `frontend/src/public/HomePage.tsx`, `lib/routes.ts` (+`routes.test.ts`), backend `modules/site/site.routes.ts` + `site.integration.test.ts`. Caveat: no automated UI test; frontend in flux.
- L23 | SATISFIED | عرض تعريف مختصر بالمنصة وفوائدها ودعوة واضحة لاتخاذ إجراء. | HomePage hero + steps + "why" + final CTA; content editable from admin (ADR-0027): `lib/home-content.ts`(+test) both sides, `site/home-content.test.ts`. Frontend in flux.
- L24 | SATISFIED | عرض الأنظمة المتاحة والقادمة، مع إظهار حالة كل نظام بوضوح. | `public/SystemsPage.tsx` (badges متاح/قريباً), `lib/public-catalog.test.ts`, backend `catalog.integration.test.ts` ("lists non-disabled products"). Frontend in flux.
- L25 | SATISFIED | اختيار النظام المطلوب، مثل نظام الشحن STARK أو النظام التجاري CAPRINA مستقبلًا. | SystemsPage -> `SystemPage.tsx` / plans links by product code; server refuses non-available products (`subscriptions.integration.test.ts` "refuses unknown, unavailable..."). Only data decides which systems exist.
- L26 | SATISFIED | اختيار نوع النشاط المدعوم داخل النظام المختار. | `public/SystemPage.tsx` activity -> `plansHref({product, activity})`; backend filter tested ("filters by activity", `catalog.integration.test.ts`).
- L27 | SATISFIED | عرض الباقات الخاصة بالنظام والنشاط، ومقارنة السعر والميزات والحدود. | `public/PlansPage.tsx`, `PlanCard.tsx`, `PlanCompare.tsx`, `lib/compare-plans.test.ts`, `lib/money.test.ts`; backend returns limits/features/trial days (tested).
- L28 | SATISFIED | عرض خيار التجربة المجانية عندما تكون مفعّلة ومسموحًا بها. | `public/TrialPage.tsx`, `lib/company-offers.ts`(+test) builds offers only for available product + plan with trial; server refuses trial-less plans (tested).
- L29 | SATISFIED | طلب إنشاء الحساب بعد أن يختار العميل الباقة أو يضغط على بدء التجربة. | `lib/plan-choice.ts` `registerHash` (+`plan-choice.test.ts`), `auth/RegisterPage.tsx` shows the chosen plan.
- L30 | SATISFIED | إنشاء حساب المستخدم وملف الشركة/المؤسسة وربطهما بالاختيار السابق. | `POST /auth/register` creates company+owner in one transaction (`auth.integration.test.ts` L672-764); RegisterPage then calls `startTrial` with the chosen codes.
- L31 | SATISFIED | إنشاء الاشتراك أو التجربة في الخادم والتحقق من شروطها قبل تفعيل الوصول. | `POST /subscriptions/trial` + `subscriptions.integration.test.ts` (length from DB, one per company/product/email, concurrency winner, role checks).
- L32 | PARTIAL | توجيه العميل إلى لوحة التحكم والنظام الذي اختاره. | Lands on company panel `#/` (MySubscriptions). Entering the chosen system itself is missing: needs STARK. Buildable here: no.
- L33 | PARTIAL | عرض حالة الاشتراك وتاريخ الانتهاء وخطوات الترقية أو التجديد. | `company/MySubscriptions.tsx` shows status + end date + days left; upgrade/renew is only "كلّم الدعم" text. Missing a real upgrade/renew step: needs product rules/payment (not buildable without decision).
- L34 | PARTIAL | التعامل مع الإلغاء أو الانتهاء أو فشل الدفع برسائل واضحة وحالات آمنة. — *قيد الت | Cancel/expire/past_due messages exist (MySubscriptions `statusNote`), access cut server-side (tests). Real payment failure: no payment provider. Buildable: no.
- L35 | PARTIAL | دعم استئناف الرحلة إذا غادر العميل أثناء التسجيل أو اختيار الباقة. | Choice survives only inside the URL (`#/register?product=&plan=`); a failed trial start goes to `TRIAL_FAILED_HASH` (`lib/trial-failed.test.ts`). Missing: choice is lost if the visitor leaves and returns or logs in instead of registering. Buildable: yes, S (sessionStorage + re-validate).

### 1.2 نطاق الإصدار الأول MVP

- L38 | NEEDS_MANAGER | تأكيد قائمة الميزات المطلوبة للإصدار الأول مع المدير. | MVP feature list confirmation.
- L39 | OUT_OF_REACH | إطلاق AXOR بالصفحة العامة، والتسجيل، والأنشطة، والباقات، والتجربة، ولوحة العميل | Launch = deployment. All listed parts exist in code (public pages, register, activities, plans, trial, company panel, admin panel).
- L40 | OUT_OF_REACH | تفعيل نظام الشحن الحالي باعتباره أول نظام داخل AXOR. | STARK source/integration not in the repo.
- L41 | SATISFIED | إظهار CAPRINA على أنه «قريبًا» أو غير متاح حتى يصبح جاهزًا، دون السماح بالاشتراك | `products.status` default `coming_soon` (`schema/products.ts`); public pages show قريباً without plans; server refuses trial on non-available product (tested). CAPRINA row itself is data entered by admin.
- L42 | NEEDS_MANAGER | تأجيل الدفع الإلكتروني إذا لم يكن ضمن متطلبات الإصدار الأول، مع تصميم الاشتراكات | Decision to defer payment. Design side done: 5 states incl. `past_due`, manual activate/renew by staff (ADR-0007, tested).
- L43 | NEEDS_MANAGER | تحديد سياسة النسخ المستقلة على دومين العميل: ما الذي يشمله الشراء الكامل، والاست | Standalone-copy policy.

### 2. القرارات المعمارية الأساسية

- L50 | NEEDS_MANAGER | اعتماد MVC في الخادم: **Model** للبيانات وقواعد المجال، و**Controller** لاستقبال | Handlers live inside route files (Fastify style), no controller files; splitting them is noted as manager decision (L159).
- L51 | PARTIAL | عدم وضع منطق الأعمال داخل React components أو Controllers؛ نقل قواعد الأعمال إلى | Pure rules extracted and tested (BE `subscription-state.ts`, `entitlements.ts`, `member-policy.ts`, `permissions.ts`; FE `src/lib/*`), but transactional rules live in repositories and only `AuthService` is a service. Buildable: yes, M (refactor; TASKS says needs ADR approval).
- L52 | PARTIAL | اعتماد حدود واضحة بين الوحدات عبر Services/Interfaces وعدم السماح بالوصول العشوا | Routes never import drizzle/db (grep: none), raw driver only in `database/client.ts` (`sql-safety.test.ts`). No interfaces between modules and no static guard on cross-module table access; all repositories sit in one `database/repositories/`. Buildable: yes, S-M (static guard test).
- L54 | PARTIAL | تحديد استراتيجية العزل متعدد الشركات (Multi-tenancy) بعد فحص نظام الشحن الحالي: | Shared DB + `tenant_id` chosen and enforced (ADR-0003, `authz/tenant-scope.ts`, `tenant-isolation.integration.test.ts`). "After examining STARK" not possible. Buildable: no.
- L55 | PROCESS | اعتماد مبدأ **secure by default** و**least privilege** في كل الوحدات. | Followed: deny-by-default `authorize`, `route-guard.integration.test.ts` (every route listed, 401 before input), production env refusals (`config/env.ts`, `app.test.ts`), least-privilege DB user check.
- L57 | OUT_OF_REACH | عدم إعادة كتابة نظام الشحن الحالي تلقائيًا؛ تقييم إمكانية إعادة استخدامه أو ربطه | Needs STARK code to evaluate.

### 3. هيكل المستودع المقترح

- L147 | NEEDS_MANAGER | إعداد ESLint وPrettier وملفات إعداد مشتركة. | oxlint is configured (`frontend/.oxlintrc.json`, both `package.json`); no ESLint/Prettier/formatter. Same decision as L523.

### 4.1 فصل المسؤوليات

- L157 | PARTIAL | وضع منطق الأعمال في Services/Use Cases، لا في Controllers أو Models الضخمة. — *2 | As note says; still true: only `auth.service.ts` is a service, `subscriptions.repository.ts` holds trial/cancel rules. Buildable: yes, M; needs ADR approval.
- L158 | PARTIAL | استخدام Repositories عند الحاجة لعزل استعلامات قاعدة البيانات عن منطق المجال. — | Still true: `auth.service.ts` uses `db.transaction`/`db.update(users)` directly (L379, L498, L561, L758, L794). Buildable: yes, S-M.
- L159 | NEEDS_MANAGER | فصل Routes عن Controllers وServices وModels. — *2026-11-23: مش مفصولة: الـ handl | Handlers inline in `*.routes.ts`; splitting is flagged as manager decision.
- L160 | PARTIAL | إنشاء Validation schemas منفصلة لكل طلب إدخال أو تعديل. — *2026-11-23: كل طلب لي | Every request has a strict Zod schema + `modules/request-schemas.test.ts`; schemas sit at the top of each route file, not in separate files. Buildable: yes, S (mechanical move).

### 4.2 الوحدات والمهام

- L167 | PARTIAL | **Auth:** تسجيل، دخول، خروج، تجديد جلسة/رمز، استعادة كلمة المرور، والتحقق من الب | Register/login/logout/refresh done+tested. Reset + verification done in backend behind `AUTH_EMAIL_ENABLED` (`email-tokens.integration.test.ts`, ADR-0033). Missing: frontend pages for forgot/reset/verify (grep: none in `frontend/src`) - buildable M; real mail transport (`MAIL_TRANSPORT` only `console`, production refuses) - not buildable here.
- L168 | PARTIAL | **Users:** الملف الشخصي، الحالة، وتحديث بيانات الحساب. — *جزء منفّذ (2026-10-31، | `PATCH /auth/me` full name (`profile.integration.test.ts`, `components/UserBar.tsx`). Missing: change-email (buildable M now on auth-tokens infra, behind flag); change-password has API+tests but NO frontend UI (grep `change-password` in frontend: none) - S; sessions list UI - S.
- L169 | PARTIAL | **Tenants:** إنشاء الشركات، عضوية المستخدمين، دعوات الأعضاء، وحالة الشركة. — *قي | Members list/role/disable/enable + suspend/reactivate done+tested. Missing: invitations (permission `users:invite` unused; no `POST /members`, so a company cannot add a member at all) - buildable M on mailer/auth-tokens behind flag; company profile edit (`tenant:update` unused) - S.
- L173 | PARTIAL | **Subscriptions:** حالات الاشتراك وتواريخه والتجديد والإلغاء والانتهاء. — *قيد ا | States, dates, cancel, expiry job, manual renew all tested. Missing: automatic renewal and automatic `past_due`: depends on payment decision. Buildable: no.
- L174 | PARTIAL | **Entitlements:** تحديد الميزات والحدود التي يحق لكل اشتراك استخدامها. — *قيد ال | `entitled` flag, version pinning, users limit enforced (`members.integration.test.ts` L533-632, `entitlements.test.ts`). Other limits/features need STARK. Buildable: no.
- L175 | OUT_OF_REACH | **Shipping Integration:** واجهة تكامل آمنة مع نظام الشحن الحالي. | STARK.
- L176 | OUT_OF_REACH | **Business Integration:** تجهيز واجهة مستقبلية لإضافة CAPRINA دون تفعيل وظائف غي | CAPRINA / depends on the STARK integration interface.
- L179 | PARTIAL | **Notifications:** رسائل البريد والتنبيهات المتعلقة بالحساب والاشتراك عند الحاجة | `modules/auth/mailer.ts` (console transport) sends reset + verification links only. Missing: subscription notices (trial ending, expired, canceled) - buildable M behind the flag; real delivery - not buildable here.
- L180 | PARTIAL | **Jobs:** المهام المجدولة مثل انتهاء التجارب والاشتراكات وإرسال التنبيهات. — *قي | `expiry-job.ts` runs expiry + session purge + idempotency purge (`expiry-job.test.ts`, `session-purge.test.ts`). Missing: notification sending job - buildable M (with L179).

### 5.1 الصفحات العامة

- L188 | SATISFIED | إنشاء صفحة الأنظمة مع حالات «متاح» و«قريبًا» بشكل مفهوم. | `public/SystemsPage.tsx`, `lib/public-catalog.ts`(+test), `usePublicCatalog.ts`. Design doc `docs/designs/public-pages.md` still marked "مقترح". Frontend in flux.
- L189 | SATISFIED | إنشاء صفحة اختيار النظام والنشاط. | `public/SystemPage.tsx` (system + activities, coming-soon shows no plans), `lib/public-nav.test.ts`. Frontend in flux.
- L190 | SATISFIED | إنشاء صفحة باقات لكل نظام ونشاط. | `public/PlansPage.tsx` + `FilterLinks.tsx`; backend `GET /catalog/products/:code/plans?activity=` tested.
- L191 | SATISFIED | تصميم مقارنة سهلة بين الباقات والميزات والحدود. | `public/PlanCompare.tsx`, `lib/compare-plans.ts` + `compare-plans.test.ts`.
- L193 | PARTIAL | إنشاء صفحات الأسعار والأسئلة الشائعة والتواصل والشروط والخصوصية. ← *قيد التنفيذ | faq/contact/terms/privacy built and editable (`public/InfoPages.tsx`, `site/PageEditors.tsx`, `site.integration.test.ts`, `page-content.test.ts`). Missing: published texts (manager/legal) and a separate pricing page (`#/plans` serves). Buildable: pricing page S; texts no.
- L194 | SATISFIED | إظهار صفحات النظام القادم دون السماح بالاشتراك فيه قبل اعتماده. | SystemPage shows name+activities only for coming-soon; plans API 404s for unavailable products and trial is refused (both tested).

### 5.2 التسجيل والتهيئة

- L198 | SATISFIED | التحقق من المدخلات على الواجهة لتحسين التجربة، مع إعادة التحقق إلزاميًا على الخا | HTML constraints in `RegisterPage.tsx`, `lib/profile-name.ts`(+test), `catalog/version-draft.test.ts`; server Zod `strictObject` on every route (`request-schemas.test.ts`, `client-tampering.integration.test.ts`).
- L199 | PARTIAL | إظهار أخطاء مفهومة ومحددة دون كشف ما إذا كان بريد بعينه مسجلًا عندما يؤدي ذلك إل | Login gives one 401 for all cases (tested); reset answers the same for known/unknown (tested). Register still answers explicit 409 for a taken email (ADR-0004 s10, documented). Closing it needs a verify-first signup flow: buildable M, but a product decision.
- L200 | PARTIAL | تصميم خطوات إعداد الشركة والنشاط بعد إنشاء الحساب. | After signup only `#/start` (start a trial) exists; no company/activity setup steps, and the chosen activity is not stored on the company. Buildable: yes, M.
- L201 | SATISFIED | حفظ الاختيار السابق للباقة خلال عملية التسجيل بشكل آمن والتحقق منه مجددًا في الخ | Choice carried as codes only (`lib/plan-choice.ts` + test), re-checked against the public catalog, and the server decides length/status (`subscriptions.integration.test.ts` "rejects anything the client must not decide").

### 5.3 لوحة العميل

- L205 | PARTIAL | إنشاء Dashboard احترافية تعرض ملخص الحساب والشركة. | Company home is the subscriptions list (`company/MySubscriptions.tsx`); no summary of account + company (name, status, seats, plan). Buildable: yes, M (needs a small `GET /tenant` summary endpoint).
- L207 | PARTIAL | عرض الاستخدام الحالي مقابل حدود الباقة إن كانت هذه الحدود مدعومة. | Limits are shown (`company/PlanTerms.tsx`); current usage is not (no seat count vs `users` limit in `MembersPage.tsx`; only the `PLAN_LIMIT_REACHED` error text). Buildable: yes, S-M for users; other limits need STARK.
- L208 | PARTIAL | إتاحة إدارة بيانات الشركة والأعضاء وفق الصلاحيات. | Members by permission done (`members.routes.ts`, tests, `MembersPage.tsx`). Company data edit missing (no route uses `tenant:update`). Buildable: yes, S-M.
- L209 | NEEDS_MANAGER | إتاحة ترقية الباقة أو بدء التجديد حسب قواعد المنتج. | No upgrade/renew action for the company (only cancel). "حسب قواعد المنتج": rules and payment not decided.
- L210 | PARTIAL | إظهار حالات التحميل والفراغ والخطأ والنجاح بوضوح. | Implemented: `components/ui.tsx` `Loading`/`ErrorNote`, `.empty` blocks in every list page. No automated evidence (no component tests; `scripts/visual-check.mjs` needs external Chromium and is not in CI). Frontend in flux. Buildable: M (needs a DOM test dependency).
- L211 | PARTIAL | توفير Skeleton loaders للبيانات الثقيلة، وSpinner للعمليات القصيرة. | Implemented: skeleton cards in `Loading` and `Spinner` (`components/ui.tsx`, `index.css`). Same evidence gap as L210.
- L212 | PARTIAL | منع النقر المتكرر على الأزرار أثناء الإرسال ومعالجة حالات timeout/retry بأمان. — | `lib/useSubmit.ts`, `useSingleFlight.ts`, `lib/idempotency.ts`(+test), `lib/settler.test.ts`, GET-only retry on 503/504 in `api/client.ts` (+`client.test.ts`). Remaining per note: not exercised in a browser against a real timeout. Buildable: needs browser run.
- L214 | SATISFIED | عدم الاعتماد على إخفاء عناصر الواجهة كوسيلة لحماية الصلاحيات. | `modules/route-guard.integration.test.ts`; `client-tampering.integration.test.ts` L342 ("keeps every admin route closed..."); comment in `CompanyApp.tsx` states UI hiding is convenience only.

### 5.4 لوحة الإدارة

- L217 | SATISFIED | تصميم لوحة إدارة منفصلة بصلاحيات محمية على الخادم. | Separate lazy `catalog/AdminApp.tsx`; every `/admin/*` route requires a platform principal + permission (tests in `modules/admin/*.integration.test.ts`).
- L219 | PARTIAL | البحث والتصفية والترقيم في قوائم العملاء. | Status filter + limit/offset paging in API and UI (`tenants-admin.integration.test.ts` L162, `tenants/TenantsPage.tsx`). Missing: text search by company name/email. Buildable: yes, S.
- L220 | SATISFIED | إنشاء وتعديل وتعطيل الأنظمة والأنشطة وفق قواعد النشر. | `admin/catalog-admin.routes.ts` (products + activities create/patch incl. status), `catalog-admin.integration.test.ts` L159-187, `catalog/ProductsPage.tsx`.
- L221 | SATISFIED | إنشاء وتعديل الباقات وأسعارها وحدودها وميزاتها. | Plans + immutable versions (price, limits, features): `catalog-admin.integration.test.ts` L200-289, `catalog/PlansPage.tsx`, `PlanModals.tsx`, `VersionFields.tsx`.
- L222 | SATISFIED | التحكم في مدة التجربة وتفعيلها أو إيقافها. | `trialDays` 0-365 per plan version (0 = no trial; trial-less plan refused, tested) and `POST /admin/subscriptions/:id/extend-trial` (tested L639-659).
- L223 | SATISFIED | إدارة الاشتراكات وحالاتها مع سجل واضح لكل تغيير. | `admin/subscriptions-admin.routes.ts` (list/activate/cancel/extend), `subscription_events` + audit rows, `subscriptions.integration.test.ts` L541-671, `subscriptions/SubscriptionsPage.tsx`.
- L224 | PARTIAL | إدارة المستخدمين والأدوار وعضويات الشركات. | Company-side members/roles done. Platform side missing: no route uses `platform:users:read`; staff are created only by CLI `scripts/create-platform-user.ts`; no admin view of a company's users. Buildable: yes, M.
- L225 | PARTIAL | تأكيد إضافي للعمليات الحساسة مثل تعطيل عميل أو تغيير صلاحيات مدير. | Suspend needs a written reason + the staff member's own password (step-up) in backend (`tenants-admin.integration.test.ts` L260-292). IN FLUX at audit time: `frontend/src` never sends `currentPassword` (grep: none), so the suspend dialog in `TenantsPage.tsx` would now get 400; ADR-0034 is referenced in code but the file does not exist. Plan actions use `window.confirm`. Buildable: yes, S.
- L226 | SATISFIED | عرض سجل التدقيق للأحداث الإدارية المسموح بها. | `GET /admin/audit-logs` read-only, filters, paging (`audit-admin.integration.test.ts`), `audit/AuditPage.tsx`, `lib/audit-labels.test.ts`.
- L227 | SATISFIED | تسجيل من قام بالتغيير ومتى، مع عدم تسجيل كلمات المرور أو الرموز أو بيانات الدفع | Actor + time on every audit row; tests assert no credentials (`catalog-admin...` L397, `tenant-isolation...` L178 "refuses credentials in metadata", `auth.integration.test.ts` L484, `email-tokens...` L407).

### 6. Design System والتصميم المتجاوب

- L231 | PARTIAL | اعتماد هوية بصرية متناسقة لـ AXOR (ألوان، خطوط، مسافات، أحجام، حالات تفاعل). | Tokens (colors, type, spacing, states) in `frontend/src/index.css`/`depth.css`; identity approval by the manager pending (L435) and the design pass is in progress.
- L232 | PARTIAL | إنشاء Design System ومكونات UI قابلة لإعادة الاستخدام. | Reusable components in `components/ui.tsx`, `AppShell.tsx`, `PublicLayout.tsx`, `icons.tsx`; no written design-system reference. Buildable: yes, S (doc). In flux.
- L233 | PARTIAL | اعتماد تخطيط متجاوب Mobile-first. | Breakpoints are mostly `min-width` (640/760/768/900px) with a few `max-width` overrides; no recorded evidence. In flux.
- L234 | PARTIAL | اختبار أحجام الشاشات الصغيرة والمتوسطة والكبيرة، بما فيها الأجهزة اللوحية والشاش | Recorded checks are 390px and 1280/1440px only (`scripts/visual-check.mjs`, notes on L568); tablet and wide screens not covered. Buildable: needs a browser run.
- L235 | PARTIAL | دعم لوحة المفاتيح والتركيز المرئي والتنقل دون فأرة. | `:focus-visible` rules in 5 CSS files, native `<dialog>` modal, tab-order check in `visual-check.mjs` (`focusProblems`). Not in CI. In flux.
- L236 | PARTIAL | استخدام تباين ألوان مناسب وحالات واضحة للتركيز والخطأ والنجاح. | Contrast was computed by an ad-hoc script per L570 note; nothing in the repo proves it. Buildable: yes, S-M (token contrast unit test).
- L237 | PARTIAL | دعم اللغة العربية واتجاه RTL من البداية، مع تصميم قابل لإضافة الإنجليزية وLTR. | `<html lang="ar" dir="rtl">`, `.ltr` helpers. "Ready for English/LTR" is not: Arabic strings are hard-coded in components (only `lib/labels.ts` is centralized). Buildable: yes, L.
- L238 | PARTIAL | اختيار خطوط تدعم العربية والإنجليزية وتجنب القفزات البصرية عند التحميل. | Self-hosted `@fontsource-variable/cairo` (`main.tsx`); `font-display`/layout shift never checked (per L246 note). Buildable: S, needs browser.
- L239 | PARTIAL | استخدام أنيميشن خفيف وهادف للانتقالات والتغذية الراجعة، دون التأثير على الأداء. | Implemented in `depth.css`/`public.css` under `prefers-reduced-motion: no-preference`; performance effect not measured.
- L240 | PARTIAL | احترام إعداد `prefers-reduced-motion` وتقليل الحركة لمن يفضّل ذلك. | Motion is declared inside `no-preference` queries plus `reduce` overrides (5 CSS files); `visual-check.mjs` runs a reduced-motion matrix. Evidence not automated in CI; in flux. Close to done.
- L241 | PROCESS | تجنب الحركة المفرطة والمؤثرات الثقيلة التي تشتت المستخدم أو تبطئ الموقع. | Standing rule; followed per ADR-0021/0022/0024 limits.
- L242 | PARTIAL | توحيد حالات الأزرار: default، hover، focus، disabled، loading. | `.btn` states in `index.css`; loading state is label text + `disabled`. No automated evidence; in flux.
- L243 | PARTIAL | تصميم Skeletons وEmpty states ورسائل الخطأ ونجاح العمليات. | Same as L210/L211.
- L244 | PARTIAL | اختبار النماذج الطويلة والجداول والقوائم على الهاتف دون تمرير أفقي غير ضروري. | `visual-check.mjs` fails on horizontal overflow at 390px; last recorded run predates the design pass. Needs re-run in a browser.
- L245 | PARTIAL | اختبار إمكانية الوصول الأساسية وفق WCAG 2.2 AA قدر الإمكان. | Only mechanical checks (names, single h1, focus, forced-colors). No WCAG audit tool or checklist in repo. Buildable: M (needs axe dependency + browser).
- L246 | PARTIAL | تحسين الصور والخطوط وتقسيم الكود والتحميل الكسول عند الحاجة. — *قيد التنفيذ (202 | Code splitting done (`App.tsx` lazy AdminApp/CompanyApp, `scripts/check-dist.mjs`). Remaining per note: chunk-load failure auto-reload (S), public pages still in main bundle (S), font-display unverified.

### 7. Data Structure وقاعدة البيانات

- L262 | PARTIAL | **Feature/Entitlement:** المميزات والحدود المتاحة لكل باقة. — *قيد التنفيذ (2026 | Limits/features JSON in `plan_versions`; only `users` enforced. Rest needs STARK. Buildable: no.
- L265 | OUT_OF_REACH | **Domain/Deployment:** بيانات الدومين وحالة التحقق والنشر للعملاء الذين لديهم دو | Customer domains / standalone deployments (later phase).
- L266 | NOT_DONE_BUILDABLE | **Notification/EmailJob:** حالة الرسائل المجدولة إذا تطلب النظام تتبعها. | No email-job/outbox table; mail is sent inline by `mailer.ts`. Size M. Conditional ("if the system needs tracking").
- L267 | SATISFIED | تحديد العلاقات والقيود والفهارس وUnique constraints وForeign keys. | `database/schema/*.ts`, migrations 0000-0009, `schema.integration.test.ts` (uniques, FKs, checks), `query-plans.integration.test.ts` + ADR-0018.
- L269 | SATISFIED | إضافة `tenant_id` حيث يلزم، والتحقق منه في كل استعلام ومسار وصول متعدد الشركات. | All company-facing repositories take `TenantScope` (`members`, `tenant-users`, `tenant-subscriptions`, `tenant-audit-logs`); `tenant-isolation.integration.test.ts`, cross-company 404s in `members.integration.test.ts` L266/L408. Standing rule for future tables.
- L272 | NEEDS_MANAGER | وضع سياسة حذف/تعطيل الحسابات والاحتفاظ بالبيانات والتدقيق وفق المتطلبات القانوني | Legal/commercial retention policy. Technical base exists (`tenants.closed_at`, disable not delete).
- L273 | PARTIAL | وضع خطة نسخ احتياطي واستعادة مجربة، وليس مجرد تفعيل النسخ الاحتياطي. | `docs/runbooks/backup-restore.md` + one local restore drill. A tested plan on real infrastructure is out of reach. Buildable: no.

### 8. Authentication وAuthorization والصلاحيات

- L279 | PARTIAL | وضع سياسة لكلمات المرور ومحاولات الدخول، مع rate limiting وتأخير/حظر مؤقت متدرج | Policy + graded lockout done and tested (`password-policy.ts`, `login-throttle.ts` + tests). Remaining: counters are in process memory (`new Map` in `login-throttle.ts`). Buildable: yes, M (MariaDB-backed store, no outside service).
- L283 | PARTIAL | تفعيل التحقق من البريد واستعادة كلمة المرور بروابط قصيرة العمر ومحدودة الاستخدام | NOTE IN TASKS IS STALE. Implemented: `auth-tokens.ts` schema, migration 0009, 30-minute single-use digest-only tokens, `email-tokens.integration.test.ts` (30+ cases), ADR-0033. Missing: frontend pages (buildable M), real mail transport (no), manager answers; `docs/designs/SITEMAP.md` still says "no code".
- L284 | SATISFIED | جعل رسائل الدخول واستعادة كلمة المرور مقاومة لتعداد الحسابات. — *قيد التنفيذ (20 | Login: `auth.integration.test.ts` L180 (same 401), L374 (unknown email throttled the same). Reset: `email-tokens.integration.test.ts` L133 (same answer known/unknown), L281 (one answer for bad tokens). Feature flag off by default.
- L285 | PARTIAL | إنهاء الجلسات عند تغيير كلمة المرور أو الاشتباه باختراقها حسب سياسة واضحة. — *قي | Change-password and reset revoke all sessions (tests), reuse detection kills the family, `POST /auth/sessions/revoke-others` (tested), disabling a member revokes sessions. Missing: staff "sign this user out everywhere" action and any sessions UI. Buildable: yes, S.
- L291 | NOT_DONE_BUILDABLE | إضافة MFA لحسابات الإدارة الحساسة عند الإمكان. | No MFA code anywhere (threat-model gap #2). TOTP for platform staff is buildable without outside services. Size L.
- L292 | PARTIAL | استخدام حماية إضافية للعمليات الإدارية الحساسة، مع تسجيلها في Audit Log. | Step-up password on company suspension + `auth.step_up_failed` audit (in flux, see L225). Not applied to other sensitive actions (subscription cancel/activate, plan changes, role changes). Buildable: yes, S-M.

### 9. Security — قائمة الحماية الأساسية

- L299 | SATISFIED | تطبيق rate limiting على تسجيل الدخول والتسجيل واستعادة كلمة المرور والواجهات الح | `@fastify/rate-limit` registered in every route module (auth, admin x6, members, subscriptions, catalog, site, health) + 404s; tests `auth.integration.test.ts` L364-458, L777, `email-tokens...` L190/L196/L330/L379, `rate-limits.test.ts`.
- L308 | SATISFIED | تخزين الأسرار في environment/secret manager وعدم تضمينها في الكود أو صور الحاويا | All secrets come from env (`config/env.ts`, fail-fast tests in `app.test.ts`); `scripts/secret-scan.mjs` + test in pre-commit, `pnpm check`, CI full history; log redaction tested. No container images exist yet.
- L313 | PARTIAL | منع تسريب PII والتوكنات وكلمات المرور في logs أو أدوات التحليلات. — *قيد التنفيذ | `common/log-safe.ts` + `log-hygiene.test.ts` + `app.logging.test.ts`. Residual gaps stated in the note: static guard is a regex heuristic; free-text scrubbing does not catch phone numbers/usernames; no analytics tool to check. Buildable: S for the guard.
- L314 | OUT_OF_REACH | استخدام TLS/HTTPS لكل الاتصالات العامة، مع إعدادات آمنة للكوكيز. | TLS needs a deployment. Cookie flags are tested (`refresh-cookie.test.ts`, `auth.integration.test.ts` L626 `__Secure-`), HSTS in production (`app.test.ts` L111).
- L316 | OUT_OF_REACH | مراجعة صلاحيات الوصول للملفات والتخزين والسجلات ونسخ قواعد البيانات. | Needs real infrastructure (threat-model gap #7).
- L317 | NEEDS_MANAGER | وضع سياسة خصوصية وشروط استخدام وسياسة احتفاظ بالبيانات مناسبة للأسواق المستهدفة. | Legal texts and retention policy.
- L318 | PARTIAL | إجراء مراجعة أمنية قبل الإطلاق واختبار OWASP Top 10 ومخاطر API Security Top 10. | `docs/security/threat-model.md` + many security tests (tampering, SQL injection, SSRF guard, tenant isolation). Missing: a systematic OWASP Top 10 / API Top 10 checklist mapped to tests (buildable M, document); independent review (no).

### 10. الأداء والتوسع وتحمل المستخدمين

- L323 | PARTIAL | وضع أهداف أداء أولية قابلة للقياس (مثل زمن الاستجابة، نسبة الأخطاء، وعدد الطلبات | Draft goals only in `docs/designs/load-test.md` s2; no adopted targets. Needs manager approval of numbers.
- L324 | NOT_DONE_BUILDABLE | قياس الأداء بخط أساس قبل التحسين. | No baseline measurement or script in the repo. Size M (local script against a synthetic DB; numbers would be VM-specific).
- L329 | PARTIAL | تصميم التطبيق ليعمل بأكثر من instance عند الحاجة، وتجنب الاعتماد على ذاكرة insta | Sessions, idempotency keys and auth tokens are in the DB. In-memory per instance: login throttle, all rate limits, email-request limits; expiry job runs on every instance. Buildable: yes, M.
- L330 | NOT_DONE_BUILDABLE | نقل المهام الثقيلة أو المؤجلة إلى queue/worker عند الحاجة، مثل البريد والتقارير | Only the in-process `expiry-job.ts` timer; mail is sent inline. DB-backed outbox/worker size L. Conditional ("when needed").
- L332 | PARTIAL | وضع timeouts وretry policies آمنة، مع عدم إعادة تنفيذ العمليات المالية/الحساسة ب | DB statement timeout + 504 handler timeout + idempotency keys + GET-only client retry all tested (`request-timeout.test.ts`, `database/limits.integration.test.ts`, `idempotency*.test.ts`, FE `client.test.ts`). Remaining: handler is not cancelled (no AbortSignal), values need approval, not tried against a real slow server. Buildable: S-M.
- L334 | PARTIAL | **إزاحة التوقيت في أعمدة `DEFAULT CURRENT_TIMESTAMP(3)` (اتكشفت 2026-11-07):** M | NOTE IN TASKS IS STALE. Fixed: `SET SESSION time_zone='+00:00'` on every pool connection (`database/client.ts`, `session-time-zone.integration.test.ts`, ADR-0032). Remaining: manager confirmation (ADR says so), a runbook line to run MariaDB in UTC, and the run against a non-UTC server was not done. Buildable: S.
- L335 | OUT_OF_REACH | إجراء load testing باستخدام سيناريوهات واقعية قبل الإطلاق والتوسع. — *تصنيف: محت | Real load test. Local design draft only (`docs/designs/load-test.md`, known to contain errors per the note).
- L336 | OUT_OF_REACH | مراقبة CPU والذاكرة وزمن الاستجابة ومعدل الأخطاء واستخدام قاعدة البيانات. | Live monitoring (`infra/monitoring/` is empty).
- L338 | OUT_OF_REACH | اعتماد CDN للملفات العامة عند الحاجة، وتحسين الصور والخطوط والـ bundles. | CDN.

### 11. الاختبارات وضمان الجودة

- L348 | PARTIAL | اختبار عدم تجاوز حدود الباقة أو الاستمرار في ميزات مدفوعة بعد انتهاء الاشتراك. | Users limit and loss of entitlement after end date/cancel are tested (`members.integration.test.ts` L533-632, `subscriptions.integration.test.ts` L402-474). No paid feature other than seats exists to test: needs STARK.
- L351 | NOT_DONE_BUILDABLE | إعداد End-to-End tests لرحلة العميل من اختيار الباقة إلى لوحة النظام. | No E2E suite; `scripts/visual-check.mjs` uses stubbed API and external Chromium/playwright-core. Size L; needs a browser dependency (network install). Last leg (system board) needs STARK.
- L352 | PARTIAL | اختبار رحلة الإدارة لإنشاء باقة وتغيير مدة التجربة وتفعيل/إيقاف نظام. | API-level journey covered (`catalog-admin.integration.test.ts`: create plan, new version with trial days, product status). No browser-level test. Buildable: with L351.
- L353 | PARTIAL | اختبار Responsive UI على مقاسات وأجهزة ومتصفحات شائعة. | Chromium only (visual-check). Firefox/Safari and real devices: out of reach.
- L354 | NOT_DONE_BUILDABLE | اختبار حالات loading وempty وerror وoffline. | Only pure helpers tested (`lib/error-pages.test.ts`, `trial-failed.test.ts`); no component test for loading/empty/error/offline (`OfflineBanner.tsx`, `ErrorBoundary.tsx`). Size M; needs a DOM test dependency.
- L355 | NOT_DONE_BUILDABLE | إعداد اختبارات Accessibility أساسية. | No a11y test in the test suite. Size M; needs axe + DOM/browser dependency.
- L357 | PARTIAL | وضع بوابة تمنع الدمج عند فشل الاختبارات أو الفحوصات الأساسية. | `ci.yml` runs check + audit + secret scan on every pull request. The actual gate (branch protection) lives on the hosted repo: not buildable here.
- L358 | OUT_OF_REACH | إجراء اختبارات حمل وأمان قبل الإنتاج وتوثيق النتائج. | Load test needs real infra; security testing documented only as the threat model.

### 12. Observability والتشغيل

- L363 | SATISFIED | منع تسجيل كلمات المرور والتوكنات والأسرار والبيانات الشخصية غير الضرورية. | `common/log-safe.ts` (allowlist serializer, redaction, `maskIp`), `log-hygiene.test.ts` (12 cases), `app.logging.test.ts`, `email-tokens...` L407 (links never logged). Residual limits listed under L313.
- L364 | OUT_OF_REACH | إعداد error monitoring وتنبيهات للأخطاء غير المتوقعة. | Error monitoring service.
- L366 | OUT_OF_REACH | مراقبة زمن الاستجابة ومعدل الأخطاء والموارد والاتصالات بقاعدة البيانات. | Live monitoring.
- L367 | OUT_OF_REACH | إعداد تنبيهات عند ارتفاع الأخطاء أو فشل المهام أو قرب نفاد الموارد. | Alerting.
- L368 | PARTIAL | توثيق Runbooks للتعامل مع تعطل الخدمة أو قاعدة البيانات أو البريد. — *قيد التنفي | `docs/runbooks/incident-response.md` covers service + DB; mail section is a placeholder written before `mailer.ts` existed. Buildable: yes, S (update for the console transport and the flag).
- L369 | NEEDS_MANAGER | تحديد أهداف RPO/RTO للنسخ الاحتياطي والاستعادة بحسب أهمية النظام. — *قيد التنفيذ | RPO 24h / RTO 4h proposed in `backup-restore.md`, awaiting approval.
- L370 | OUT_OF_REACH | اختبار استعادة نسخة احتياطية دوريًا. — *قيد التنفيذ (2026-10-27): اتعملت تجربة و | Periodic restore on a real environment.
- L371 | PARTIAL | فصل بيئات development وtest/staging وproduction. | `NODE_ENV` dev/test/production with production-only refusals; tests always use `axor_test` (`test/setup.ts`, CI). Staging: out of reach.
- L372 | PROCESS | عدم استخدام بيانات الإنتاج الحقيقية في بيئة الاختبار دون ضوابط وإخفاء مناسب. | Followed: no production exists; tests use synthetic `.test` data.

### 13. CI/CD والنشر

- L376 | PARTIAL | إعداد Git workflow واضح وفروع وPull Requests ومراجعات. | Hook + CI + Dependabot (ADR-0008). No written workflow (branch naming, review rules, commit format). Buildable: doc S; PR reviews need a hosted repo.
- L379 | OUT_OF_REACH | إدارة أسرار النشر في مخزن الأسرار الخاص بالمنصة، وليس في ملفات YAML. | No deployment pipeline. CI YAML holds only throwaway test DB credentials.
- L380 | OUT_OF_REACH | إنشاء بيئة staging قريبة من الإنتاج. | Staging.
- L382 | OUT_OF_REACH | تنفيذ نشر تدريجي أو آمن قدر الإمكان مع health checks. | Deployment (health endpoints exist: `/health`, `/health/ready`).
- L383 | PARTIAL | تجهيز rollback للتطبيق عند فشل الإصدار، مع مراعاة توافق تغييرات قاعدة البيانات. | Rollback documented (`docs/runbooks/deploy.md`, ADR-0009 forward-fix, `migration-policy.test.ts`). Never exercised: out of reach.
- L384 | OUT_OF_REACH | إعداد HTTPS وتجديد الشهادات وإعدادات الدومين. | HTTPS/certificates/domain.
- L385 | OUT_OF_REACH | إعداد نسخ احتياطية مشفرة ومقيدة الصلاحيات. | Real backups (procedure documented in `backup-restore.md`).
- L387 | OUT_OF_REACH | عدم نشر تحديث إلى العملاء أو الأنظمة المستقلة قبل اختبار توافقه مع النسخ المدعوم | Standalone copies do not exist.

### 14. SEO والمحتوى والخصوصية

- L391 | PARTIAL | إعداد عناوين صفحات وأوصاف meta فريدة وواضحة. — *قيد التنفيذ (2026-11-19): العناو | Titles done (`lib/page-title.ts` + test). Meta description/Open Graph need final texts and domain; hash routing + `noindex` make per-page SEO moot until a routing decision.
- L392 | NOT_DONE_BUILDABLE | إنشاء sitemap وrobots.txt حسب استراتيجية الفهرسة. | No `robots.txt` or sitemap in `frontend/public/`. Size S, but the indexing strategy and final domain are manager decisions (site is `noindex` today).
- L393 | NEEDS_MANAGER | استخدام canonical URLs عند الحاجة. | Needs final domain and the real-paths/prerender decision (hash routes cannot have canonicals).
- L394 | PARTIAL | تحسين سرعة الصفحة وتجربة الهاتف ومؤشرات Core Web Vitals. | Code splitting + bundle check only. Core Web Vitals need measurement on a deployed site.
- L395 | PARTIAL | وضع صفحات عامة واضحة للأنظمة والباقات والأسئلة الشائعة. | Systems and plans pages done; FAQ page exists but has no published content (manager text).
- L396 | PARTIAL | عدم فهرسة صفحات الحساب ولوحات التحكم والبيانات الخاصة. | Whole SPA carries `<meta name="robots" content="noindex">` (`frontend/index.html`); API sends `cache-control: no-store` on private routes. No test asserts the tag survives the build. Buildable: yes, S (assert in `scripts/check-dist.mjs`).
- L397 | SATISFIED | عدم الاعتماد على robots.txt لحماية صفحات خاصة؛ الحماية الحقيقية من الخادم. | Protection is server-side: `route-guard.integration.test.ts`, `client-tampering.integration.test.ts`; no robots.txt is relied on (none exists).
- L398 | PARTIAL | إعداد صفحات الشروط والخصوصية والتواصل وسياسة ملفات الارتباط عند انطباقها. ← *قيد | Terms/privacy/contact pages built (ADR-0028), empty until published. Cookie policy: decision needed.
- L399 | NEEDS_MANAGER | توفير بيانات وصفية ومشاركة اجتماعية مناسبة للصفحات العامة. | No OG/meta tags; needs texts, image and final domain.
- L400 | PARTIAL | دعم RTL والعربية من البداية، وتجهيز قابلية الترجمة دون ربط النصوص بالمنطق. | RTL/Arabic done. Translation readiness not: strings are inside components. Buildable: yes, L (same as L237).

### 15. ربط STARK وإضافة CAPRINA

- L404 | OUT_OF_REACH | مراجعة بنية STARK الحالية والـ APIs وقاعدة البيانات ونظام المصادقة قبل تحديد طري | STARK source not available.
- L405 | OUT_OF_REACH | توثيق ما يمكن إعادة استخدامه وما يحتاج إلى تعديل. | STARK.
- L406 | OUT_OF_REACH | تحديد واجهة تكامل مستقرة بين AXOR ونظام الشحن. | STARK.
- L407 | OUT_OF_REACH | إنشاء آلية ربط هوية آمنة، دون تمرير JWT في URL أو كشف أسرار للمتصفح. | STARK.
- L408 | OUT_OF_REACH | التحقق من الاشتراك والصلاحيات في كل طلب يصل إلى وظائف الشحن. | STARK.
- L409 | OUT_OF_REACH | ضمان عزل بيانات الشركات في كل جداول وواجهات الشحن ذات الصلة. | STARK.
- L410 | OUT_OF_REACH | توحيد تجربة المستخدم داخل دومين AXOR قدر الإمكان. | STARK.
- L411 | OUT_OF_REACH | اختبار فشل التكامل وانتهاء الجلسة وإلغاء الاشتراك. | STARK.
- L412 | PARTIAL | إبقاء CAPRINA غير متاح حتى اكتماله، مع واجهة تكامل واضحة لإضافته لاحقًا. | Unavailability is enforced and tested (see L41). The integration interface for CAPRINA depends on the STARK interface: out of reach.
- L413 | SATISFIED | اختبار إضافة نظام جديد دون تغيير جوهري في آلية الحسابات والاشتراكات العامة. | AXOR side only: tests create arbitrary products/plans and subscribe to them with no code change (`catalog-admin.integration.test.ts` L200, `subscriptions.integration.test.ts` L295 "try a different product"). A real second system is untested.

### 16. النسخ المستقلة والدومينات الخاصة (مرحلة لاحقة)

- L417 | NEEDS_MANAGER | تعريف الفرق التجاري والتقني بين الاشتراك المركزي وشراء نسخة مستقلة. | Commercial definition.
- L418 | NEEDS_MANAGER | تحديد ما إذا كانت النسخة المستقلة تشمل استضافة أو كودًا مصدريًا أو ترخيص استخدام | Commercial definition.
- L419 | OUT_OF_REACH | تصميم عملية آمنة للتحقق من ملكية الدومين قبل ربطه. | Customer domains (later phase); threat noted in threat-model s6.
- L420 | OUT_OF_REACH | إدارة شهادات HTTPS والدومينات وحالات التفعيل والانتهاء. | Certificates/domains.
- L421 | NEEDS_MANAGER | تحديد طريقة تحديث النسخ المستقلة والتوافق بين الإصدارات. | Update policy for standalone copies.
- L422 | NEEDS_MANAGER | وضع خطة ترخيص ودعم ونسخ احتياطي واستعادة لكل نسخة. | Licensing/support plan.
- L423 | OUT_OF_REACH | عزل أسرار وبيانات كل عميل مستقل عن العملاء الآخرين. | Standalone deployments.
- L424 | OUT_OF_REACH | اختبار النشر والتحديث والاسترجاع قبل بيع هذه الخدمة. | Standalone deployments.
- L425 | PROCESS | عدم تفعيل النشر المستقل قبل اعتماد خطة تشغيل وصيانة واضحة. | Followed: no standalone-deployment feature exists in code.

### المرحلة A — التحضير والتصميم

- L430 | NEEDS_MANAGER | تثبيت نطاق MVP مع المدير. | Same as L38.
- L431 | OUT_OF_REACH | مراجعة STARK الحالي وتوثيق التكامل المطلوب. | STARK.
- L432 | NEEDS_MANAGER | اعتماد مخطط معماري أولي وقرارات ADR. | `docs/architecture/*` and 31 ADRs exist; adoption is the manager's (ADR-0032 itself says "needs confirmation"). Numbering gap: 0030 and 0031 missing though `visual-check.mjs` cites 0030.
- L434 | PARTIAL | إعداد wireframes وتدفق العميل ولوحة الإدارة. | Customer flow documented (`docs/designs/public-pages.md`, architecture docs); no wireframes and no admin-panel flow document. Buildable: yes, S-M (docs).
- L435 | NEEDS_MANAGER | اعتماد الهوية البصرية والـ Design System. | Approval of identity/design system (design pass in progress).

### المرحلة B — أساس المشروع

- L439 | PARTIAL | إعداد React وNode.js وTypeScript وأدوات الجودة. | React 19 + Vite, Fastify, TypeScript, vitest, oxlint, tsc, hook, CI all set. Only the ESLint+Prettier-vs-oxlint decision remains (L147/L523).

### المرحلة C — الحسابات والشركات

- L446 | PARTIAL | تنفيذ الشركات والعضويات والأدوار والصلاحيات. | Companies, roles, permission table, member management tested. A company still cannot add a member (no invite/create route). Buildable: yes, M.
- L447 | PARTIAL | تنفيذ استعادة كلمة المرور والتحقق من البريد إذا كانا ضمن النطاق. | Backend done and tested behind the flag (see L283); frontend missing. Buildable: yes, M.

### المرحلة D — الأنظمة والباقات والتجربة

- L451 | SATISFIED | تنفيذ كتالوج الأنظمة والأنشطة. — *قيد التنفيذ (2026-10-19): واجهة القراءة العامة | NOTE IN TASKS IS STALE: admin management exists (`catalog-admin.routes.ts` + tests, `catalog/ProductsPage.tsx`) besides the public read API. Real content is the manager's data.
- L452 | PARTIAL | تنفيذ الباقات والميزات والحدود. — *قيد التنفيذ (2026-10-19): `GET /catalog/produ | Plans/versions/limits/features create + publish tested. Enforcement of limits other than `users` needs STARK.
- L453 | PARTIAL | تنفيذ التجارب والاشتراكات وحالات الانتهاء. — *قيد التنفيذ (2026-10-22): الـ API | API, platform UI and company UI (`company/MySubscriptions.tsx`, `StartTrial.tsx`) exist. Missing: `isEntitled` -> real system access (STARK) and payment.

### المرحلة E — الواجهة ولوحات التحكم

- L459 | SATISFIED | تنفيذ الصفحة الرئيسية وصفحات الأنظمة والباقات. | `public/HomePage.tsx`, `SystemsPage.tsx`, `SystemPage.tsx`, `PlansPage.tsx` + lib tests. Frontend in flux.
- L460 | PARTIAL | تنفيذ onboarding ولوحة العميل. | Company panel exists; onboarding steps and summary dashboard missing (L200, L205).
- L461 | SATISFIED | تنفيذ لوحة الإدارة ومؤشراتها وقوائمها. | `overview/OverviewPage.tsx` + `overview-admin.integration.test.ts` + `lib/overview.test.ts` (ADR-0029); list pages for products, plans, subscriptions, tenants, audit, site. Frontend in flux.
- L462 | PARTIAL | إكمال responsive design وRTL وإمكانية الوصول. | See L234, L237, L245.
- L463 | PARTIAL | إكمال loaders والرسائل والأنيميشن الخفيف. | Implemented (L210-211, L239); evidence not automated; in flux.

### المرحلة F — ربط نظام الشحن

- L466 | OUT_OF_REACH | اعتماد تصميم التكامل مع STARK. | STARK.
- L467 | OUT_OF_REACH | تنفيذ الهوية والصلاحيات عبر التكامل. | STARK.
- L468 | OUT_OF_REACH | اختبار وظائف الشحن وعزل البيانات. | STARK.
- L469 | OUT_OF_REACH | إجراء اختبارات End-to-End للرحلة الكاملة. | Full journey includes STARK.

### المرحلة G — الاستعداد للإطلاق

- L472 | PARTIAL | إكمال فحوصات الأمان والاعتماديات. | CI audit job (`pnpm audit --prod --audit-level=high`), secret scan, Dependabot. Not re-run by this audit (no network). Systematic review missing (L318).
- L473 | OUT_OF_REACH | إكمال load tests وتحسين الاختناقات المكتشفة. | Real load tests.
- L474 | OUT_OF_REACH | إعداد النسخ الاحتياطي والاستعادة والمراقبة. | Real backups + monitoring (docs only).
- L475 | OUT_OF_REACH | اختبار staging وقائمة قبول الإصدار. | Staging.
- L476 | OUT_OF_REACH | إطلاق MVP ومراقبة الأداء والأخطاء. | Launch.
- L477 | OUT_OF_REACH | توثيق الدروس المستفادة وترتيب التحسينات التالية. | Post-launch.

### المرحلة H — ما بعد الإطلاق

- L480 | OUT_OF_REACH | إضافة الدفع الإلكتروني عند اعتماد المتطلبات. | Payment provider.
- L481 | OUT_OF_REACH | إضافة CAPRINA بعد اكتماله. | CAPRINA.
- L482 | NOT_DONE_BUILDABLE | إضافة إشعارات الاشتراك والتقارير المتقدمة حسب الأولوية. | Subscription notifications: size M on the existing mailer behind the flag (see L179). Advanced reports: priority is the manager's.
- L483 | OUT_OF_REACH | إضافة الدومينات والنسخ المستقلة بعد اعتماد نموذج التشغيل. | Domains/standalone copies.
- L484 | PROCESS | مراجعة الأداء والأمان وتجربة المستخدم بشكل دوري. | Standing periodic review; nothing to finish.

### 18. معايير قبول الإطلاق (Release Gate)

- L490 | OUT_OF_REACH | رحلة العميل من الصفحة الرئيسية إلى الباقة ثم التسجيل ثم لوحة النظام تعمل بالكامل | Works up to the company panel; "system board" needs STARK.
- L491 | SATISFIED | الباقات والأسعار ومدة التجربة مصدرها إعدادات الخادم وقاعدة البيانات، وليست قيمًا | `subscriptions.integration.test.ts` L186 (length from plan), L271; `client-tampering.integration.test.ts` L230/L299; catalog read from DB.
- L492 | SATISFIED | الصلاحيات مفروضة على الخادم ومختبرة، مع عزل بيانات الشركات. | `authz/permissions.test.ts`, `route-guard.integration.test.ts`, `tenant-isolation.integration.test.ts`, per-module role tests.
- L493 | PARTIAL | لا توجد ثغرات حرجة أو عالية غير معالجة في نتائج الفحوصات المتاحة. | Cannot be confirmed here: `pnpm audit` needs network. Known open gaps in threat-model s7 (no MFA, in-memory throttle) are not rated.
- L494 | PARTIAL | جميع الاختبارات المطلوبة وlint وtypecheck وbuild ناجحة. | Not run by this audit (read-only; other agents are running tests). Must be re-run with `pnpm check` after the frontend pass and the step-up change settle.
- L495 | PARTIAL | الواجهة تعمل على الهاتف والتابلت والويب، مع حالات التحميل والخطأ والفراغ. | Phone (390) and desktop checked historically; tablet not; in flux.
- L496 | OUT_OF_REACH | HTTPS والأسرار وإعدادات الإنتاج والنسخ الاحتياطي مضبوطة. | HTTPS and real backups. Production config refusals are tested (`app.test.ts` L270-359).
- L497 | OUT_OF_REACH | السجلات والمراقبة والتنبيهات الأساسية تعمل دون تسريب بيانات حساسة. | Monitoring/alerts. Log hygiene part is tested.
- L498 | SATISFIED | توجد خطة نشر وتراجع واستعادة موثقة. | `docs/runbooks/deploy.md` (deploy + rollback), `backup-restore.md`, `incident-response.md`, ADR-0009. Written before a host was chosen; never exercised.
- L499 | PARTIAL | التوثيق وملف `TASKS.md` محدثان. | Drift today: TASKS.md and `docs/designs/SITEMAP.md` do not reflect ADR-0032/0033, sessions routes or step-up; code cites ADR-0034 and `visual-check.mjs` cites ADR-0030, neither file exists; `docs/runbooks/deploy.md` env list lacks `AUTH_EMAIL_ENABLED` and `MAIL_TRANSPORT`. Buildable: yes, S.
- L500 | NEEDS_MANAGER | تمت مراجعة الإصدار وقبوله من المسؤول عن المنتج. | Product owner acceptance.

### 20. مقترحات إضافية (بانتظار موافقة المدير)

- L521 | PARTIAL | **تهيئة Git:** `git init` أو ربط مستودع جديد، مع حماية الفرع الرئيسي، وتسمية الف | Local git repo with `.githooks/pre-commit`. Main-branch protection needs a hosted repo; branch naming / commit format not written down (only Dependabot prefixes). Buildable: doc S.
- L522 | NOT_DONE_BUILDABLE | **حزمة `packages/shared-types`** مبكرًا لمشاركة أنواع واجهة API بين الواجهة والخ | `packages/` holds only `.gitkeep`; API types are duplicated in `frontend/src/api/*.ts`. Size M.
- L523 | NEEDS_MANAGER | **قرار أدوات الفحص:** قالب Vite الحالي يأتي بـ `oxlint`؛ تأكيد إبقائه أو الانتقا | oxlint vs ESLint+Prettier. Hook part done without lint-staged.
- L524 | SATISFIED | **Feature flags في قاعدة البيانات** للتحكم في حالة الأنظمة (متاح / قريبًا / معطل | `products.status` (available/coming_soon/disabled) in DB, `PATCH /admin/catalog/products/:id` (tested), public catalog and trial obey it (tested). The section itself awaits manager approval.
- L526 | NOT_DONE_BUILDABLE | **توليد OpenAPI** من schemas الخادم لتوثيق `docs/api/` تلقائيًا. | `docs/api/` holds only `.gitkeep`; no OpenAPI generation. Size M (Zod schemas exist for every route).

### 21.3 قواعد استخدام المهارات

- L556 | NEEDS_MANAGER | **التثبيت قرار المدير.** لحد دلوقتي اتقرت README بس. قبل تثبيت أي مهارة: اقرأ `S | Installing agent skills. Not done by this audit by instruction.
- L557 | NEEDS_MANAGER | تشغيل `impeccable init` لكتابة `PRODUCT.md` (الجمهور والقيود)، ومراجعته مع المدي | Requires the skill install; no `PRODUCT.md` in the repo.
- L558 | PROCESS | كل تغيير في الشكل يتفحص قبل ما يتعلّم `[x]`: فاتح وداكن، وعرض 390px من غير overf | Tooling exists (`frontend/scripts/visual-check.mjs`: light/dark, 390px overflow, reduced motion, CSP console). Whether the current design pass follows it cannot be seen from the repo yet.
- L559 | PROCESS | الميل والحركة ثلاثية الأبعاد ممنوعين على الجداول والنماذج (بيانات كتير)، وبـ `ro | Mostly followed (`depth.css` uses `rotateX` only). Deviation to review: `shell.css` has 2 `rotateY(` and `public.css` 1 `rotateZ(` (possibly the sidebar/hero covered by ADR-0022/0024).

### 21.4 تحويل الواجهة الحالية لـ 3D

- L568 | PARTIAL | فحص لوحة الشركة (`#/`، `#/start`، `#/members`) والصفحات العامة بالقائمة الجديدة | Chromium checks recorded in the note. Firefox and Safari: out of reach. `.side-item` forced-colors check still open; all of it must be redone after the design pass.
- L569 | PARTIAL | مراجعة كل صفحة واحدة واحدة (الدخول، التسجيل، الباقات العامة، اشتراكاتي، الأعضاء، | In progress right now (frontend design pass). Size M.
- L570 | NEEDS_MANAGER | تشغيل `impeccable audit` و`critique` على الشاشات الحالية بعد التثبيت، وترتيب الن | Full `impeccable audit/critique` needs the skill installed; only the mechanical part was done.
- L571 | NEEDS_MANAGER | قرار المدير: هل عايز مشاهد 3D حقيقية (WebGL) في الصفحة العامة؟ ده بيحتاج مراجعة | WebGL 3D decision.

### 22.2 القواعد

- L593 | NEEDS_MANAGER | **التثبيت قرار المدير، ونفس شرط §21.3:** قبل التثبيت اقرا `SKILL.md` وprompts `a | EGM install decision.
- L594 | NEEDS_MANAGER | **قرار المدير 2026-11-07 (الوضع اليدوي، بديل التثبيت):** الاعتماد على الحزمتين ` | Manual goldfish mode depends on the manager pasting the packs and returning reports.
- L595 | PROCESS | **أي بند محتاج قرارات تصميم** (مش إصلاح bug بسيط) يمشي: `brainstorm` ثم `draft` | Not fully followed: password reset/verification was implemented (ADR-0033) while its design doc is still "not reviewed by goldfish" and the six manager questions are unanswered. Should be stated in the log.
- L596 | PROCESS | **المستند المعتمد** بيتحفظ في `docs/designs/` مع `SITEMAP.md` فهرس. العلاقة بـ A | Followed in form (`docs/designs/` + `SITEMAP.md`), but SITEMAP statuses are stale (password reset listed as "no code").
- L597 | PROCESS | **سطر «اتراجع بـ goldfish»** في سجل التقدم لأي تصميم: مين راجع، وكام مرحلة، وإيه | Followed so far (docs say "مش متراجع بـ goldfish"); needs the same line for today's work.
- L598 | NEEDS_MANAGER | **Definition of Done (§0):** تضاف جملة «لو البند اتصمّم بـ EGM، المستند في `docs | Depends on EGM install (`egm-drift-report`); adding the sentence to section 0 is trivial once decided.
- L599 | NEEDS_MANAGER | **skill سياق المشروع (اختياري حسب الدليل):** `_agents/skills/axor_elephant/SKILL | To be written after the install decision; `_agents/` does not exist.

## Top buildable gaps

The 15 most valuable PARTIAL / NOT_DONE_BUILDABLE items of size S or M, most valuable first. All are buildable inside the repo without outside services unless noted.

1. **L225 / L292 (S)** Wire the step-up password into the frontend suspend dialog (`frontend/src/tenants/TenantsPage.tsx`, `api/tenants.ts`) and write the missing ADR-0034. Until then suspension from the UI is broken.
2. **L167 / L283 / L447 (M)** Frontend pages for "forgot password", "set new password" and "verify email" on top of the tested backend (`/auth/password-reset/*`, `/auth/email-verification/*`), hidden while the flag is off.
3. **L168 / L285 (S)** Account screen: change-password form (API exists and is tested, no UI) and the sessions list with "sign out other devices" (`GET /auth/sessions`, `POST /auth/sessions/revoke-others`).
4. **L169 / L446 (M)** Member invitations: `POST /members` invite + accept link using `auth_tokens` and `mailer.ts` behind the same flag. Today a company cannot add a second user at all.
5. **L499 / L17 (S)** Bring docs in line: update TASKS.md notes (L283, L334, L451) and the log, `docs/designs/SITEMAP.md`, `deploy.md` env list, and add or renumber ADR-0030/0031/0034.
6. **L207 (S-M)** Show seat usage against the plan `users` limit in the company panel (count already computed server-side for enforcement).
7. **L205 / L208 (M)** Company summary dashboard + edit company name (`tenant:update` permission exists, no route uses it).
8. **L219 (S)** Text search in the admin companies list (API query + input in `TenantsPage.tsx`).
9. **L279 / L329 (M)** Move login-throttle and email-request counters from process memory to a MariaDB table so more than one instance is safe.
10. **L179 / L180 / L482 (M)** Subscription notices (trial ending, expired, canceled) as a fourth task in `expiry-job.ts` through `mailer.ts`, behind the flag.
11. **L35 (S)** Keep the chosen plan across leaving/returning and across login (sessionStorage, re-validated against the catalog and the server).
12. **L396 (S)** Assert `noindex` in `frontend/scripts/check-dist.mjs` so a build cannot ship without it.
13. **L526 / L522 (M each)** Generate OpenAPI into `docs/api/` from the Zod schemas; then a `packages/shared-types` package so the frontend stops duplicating API types.
14. **L318 (M)** OWASP Top 10 / API Security Top 10 checklist in `docs/security/` that maps each risk to the test that covers it and lists what is uncovered.
15. **L334 / L368 (S)** Close the time-zone item: runbook line to run MariaDB in UTC + get the manager's confirmation of ADR-0032; rewrite the mail section of `incident-response.md` for the console transport and the flag.

Not in the list because they need a new dependency or a browser (no network/RAM now): L351 E2E, L354 component state tests, L355 a11y tests, L245 WCAG audit. L291 MFA is buildable but L.

