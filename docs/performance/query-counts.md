# عدد الاستعلامات لكل مسار

الجولة السادسة (2026-12-01). الوثيقة دي بتجاوب على سؤال واحد: **كل مسار في الـ API بيبعت كام جملة SQL،
وهل العدد ده بيزيد لما البيانات تكبر (مشكلة N+1)؟**

## الخلاصة

- **مفيش N+1 في أي مسار من الـ 73.** كل مسارات القراية (33) اتنادت مرتين، مرة على بيانات صغيرة ومرة بعد
  ما البيانات كبرت، والعدد طلع **هو هو بالظبط** في المرتين. وده كان الحال قبل الجولة دي: الفحص ما لقاش
  حاجة تتصلّح، بس قبل كده ما كانش فيه حارس بيثبتها على كل المسارات.
- القراية: من 0 لـ 7 جمل. الكتابة: من 3 لـ 13 جملة.
- اللي فوق 10: `POST /subscriptions/trial` (13)، `POST /subscriptions/:productCode/cancel` (12)،
  `POST /auth/register` (11)، `POST /members/:id/enable` (11)، `PATCH /company/profile` (11)،
  `PATCH /admin/tenants/:id` (11). كلهم كتابة في معاملة واحدة: `BEGIN` و `COMMIT`، قفل الصف، فحص الحد أو
  الحالة، الكتابة، حدث الاشتراك أو سطر التدقيق، وقراية الرد. العدد ثابت ومش مربوط بحجم البيانات.

## الأرقام دي معناها إيه

- العدد فيه **كل** اللي الطلب بيبعته عن طريق Drizzle: التحقق من الجلسة (جملة واحدة في كل مسار محتاج
  دخول)، `BEGIN` و `COMMIT`، وسطر التدقيق اللي بيتكتب بعد الرد.
- الكاش مقفول في القياس (الكاش العام وكاش لوحة التحكم)، فده تمن الطلب من غير كاش. في التشغيل العادي
  المسارات العامة ومؤشرات اللوحة بتتخدم من الكاش لمدة 5 ثواني.
- `GET /health/ready` بيعمل ping من الـ pool مباشرة مش من Drizzle، فبيظهر 0.
- العمود التالت: عدد الصفوف اللي رجعت في المرة الصغيرة ← المرة الكبيرة. لازم يزيد، عشان «العدد ما
  زادش» ما تبقاش صح بالصدفة.
- `GET /admin/tenants` متقاس بـ `sort=renewal` على صفحة مش مليانة (أغلى حالة: 7). لما الشركات اللي ليها
  تجديد تملى الصفحة بيبقى 6، وبالترتيب العادي 6.

## الحارس

`backend/src/query-counts.integration.test.ts` (55 اختبار، على MariaDB حقيقية وعن طريق HTTP):

1. **كل مسار في `route-inventory.ts` لازم يبقى له طلب مكتوب هنا**، ولازم يرجع 2xx. مسار جديد من غير طلب
   بيفشّل الاختبار.
2. **كل GET بيتنادى مرتين** (3 شركات و 12 مستخدم، وبعدين 63 شركة و 192 مستخدم و 71 اشتراك و 150 سطر
   تدقيق و 10 أنظمة). لو العدد اختلف، أو القايمة ما رجّعتش صفوف أكتر، الاختبار بيفشل.
3. **مفيش مسار يعدّي 20 جملة.**
4. **الجدول اللي تحت متثبّت.** أي تغيير يخلّي مسار يبعت جملة زيادة (أو أقل) بيفشّل الاختبار لحد ما
   الجدول يتولّد من جديد عن قصد:

   ```
   UPDATE_QUERY_COUNTS=1 pnpm --filter backend exec vitest run src/query-counts.integration.test.ts
   ```

العدّ نفسه بييجي من `onQuery` في `createDatabase` (`backend/src/database/client.ts`): اختياري، ومش
متوصّل في الإنتاج.

الحارس القديم في `database/query-plans.integration.test.ts` (على مستوى الـ repository، بصفحات 5 و 100)
لسه موجود؛ ده بيكمّله من ناحية الـ HTTP وبيغطي كل المسارات مش اللي حد افتكر يضيفها.

## الجدول

<!-- query-counts:begin -->
| المسار | استعلامات | صفوف الرد (صغير ← كبير) |
|---|---:|---|
| `GET /health` | 0 | - |
| `GET /health/ready` | 0 | - |
| `GET /catalog/products` | 2 | 2 ← 10 |
| `GET /catalog/products/:productCode/plans` | 2 | 2 ← 8 |
| `GET /auth/me` | 1 | - |
| `GET /auth/sessions` | 3 | 1 ← 5 |
| `GET /site/home` | 1 | - |
| `GET /media/:name` | 0 | - |
| `GET /admin/media` | 1 | - |
| `GET /site/pages/:key` | 1 | - |
| `GET /admin/site/home` | 2 | - |
| `GET /admin/site/pages/:key` | 2 | - |
| `GET /subscriptions` | 3 | 1 ← 9 |
| `GET /admin/subscriptions` | 3 | 3 ← 71 |
| `GET /admin/catalog` | 5 | 2 ← 10 |
| `GET /admin/audit-logs` | 3 | 8 ← 100 |
| `GET /members` | 2 | 8 ← 48 |
| `GET /members/usage` | 6 | - |
| `GET /admin/tenants` | 7 | 3 ← 63 |
| `GET /admin/overview` | 4 | - |
| `GET /company/profile` | 5 | - |
| `GET /company/audit-logs` | 2 | 7 ← 11 |
| `GET /admin/dashboard` | 5 | - |
| `GET /admin/renewals` | 4 | 3 ← 63 |
| `GET /admin/renewals/calendar` | 4 | 3 ← 71 |
| `GET /admin/renewals/calendar/day` | 3 | 3 ← 71 |
| `GET /admin/renewals/forecast` | 2 | 3 ← 71 |
| `GET /admin/search` | 3 | 1 ← 17 |
| `GET /admin/tenants/:id` | 6 | - |
| `GET /admin/tenants/:id/members` | 3 | 8 ← 48 |
| `GET /admin/tenants/:id/events` | 3 | 1 ← 9 |
| `GET /admin/permissions` | 1 | - |
| `GET /admin/settings` | 1 | - |
| `GET /admin/exports/companies.csv` | 5 | 3 ← 63 |
| `GET /admin/exports/renewals.csv` | 5 | 3 ← 71 |
| `GET /company/tickets` | 2 | 1 ← 9 |
| `GET /company/tickets/:id` | 3 | 1 ← 13 |
| `GET /company/notifications` | 6 | 2 ← 14 |
| `GET /admin/tickets` | 2 | 2 ← 18 |
| `GET /admin/tickets/waiting` | 2 | - |
| `GET /admin/notifications` | 6 | 4 ← 19 |
| `GET /admin/tickets/:id` | 3 | 1 ← 13 |
| `GET /admin/announcements` | 2 | 2 ← 18 |
| `GET /admin/platform-users` | 2 | 2 ← 22 |
| `GET /company/systems` | 2 | - |
| `GET /integrations/:code/tenants/:tenantId` | 1 | - |
| `GET /integrations/:code/tenants/:tenantId/users/:userId` | 1 | - |
| `DELETE /admin/media/:id` | 3 | - |
| `POST /admin/media` | 2 | - |
| `POST /auth/register` | 11 | - |
| `POST /auth/login` | 3 | - |
| `POST /auth/refresh` | 6 | - |
| `PATCH /auth/me` | 5 | - |
| `POST /auth/sessions/revoke-others` | 5 | - |
| `POST /auth/change-password` | 10 | - |
| `POST /auth/password-reset/request` | 6 | - |
| `POST /auth/password-reset/confirm` | 10 | - |
| `POST /auth/email-verification/request` | 7 | - |
| `POST /auth/email-verification/confirm` | 7 | - |
| `POST /auth/logout` | 4 | - |
| `PUT /admin/site/home` | 7 | - |
| `PUT /admin/site/pages/:key` | 7 | - |
| `POST /subscriptions/trial` | 13 | - |
| `POST /subscriptions/:productCode/cancel` | 12 | - |
| `POST /admin/subscriptions/:id/extend-trial` | 9 | - |
| `POST /admin/subscriptions/:id/activate` | 9 | - |
| `POST /admin/subscriptions/:id/renew` | 9 | - |
| `POST /admin/subscriptions/:id/change-plan` | 10 | - |
| `POST /admin/subscriptions/:id/cancel` | 9 | - |
| `POST /admin/catalog/products` | 8 | - |
| `PATCH /admin/catalog/products/:id` | 9 | - |
| `POST /admin/catalog/products/:id/activities` | 7 | - |
| `PATCH /admin/catalog/activities/:id` | 7 | - |
| `POST /admin/catalog/products/:id/plans` | 10 | - |
| `POST /admin/catalog/plans/:id/versions` | 10 | - |
| `PATCH /admin/catalog/plans/:id` | 8 | - |
| `POST /members/invitations` | 14 | - |
| `POST /members/:id/invitation` | 9 | - |
| `DELETE /members/:id/invitation` | 9 | - |
| `POST /admin/tenants` | 9 | - |
| `POST /admin/tenants/:id/owner-invitation` | 8 | - |
| `POST /auth/invitation/preview` | 2 | - |
| `POST /auth/invitation/accept` | 11 | - |
| `POST /company/tickets` | 10 | - |
| `POST /company/tickets/:id/messages` | 10 | - |
| `POST /admin/tickets/:id/messages` | 9 | - |
| `POST /company/tickets/:id/close` | 9 | - |
| `POST /admin/tickets/:id/close` | 8 | - |
| `POST /company/notifications/seen` | 2 | - |
| `POST /admin/notifications/seen` | 2 | - |
| `POST /admin/announcements` | 6 | - |
| `PATCH /admin/announcements/:id` | 7 | - |
| `POST /admin/announcements/:id/end` | 6 | - |
| `DELETE /admin/announcements/:id` | 6 | - |
| `POST /admin/tenants/:id/subscriptions` | 9 | - |
| `PATCH /members/:id/role` | 8 | - |
| `POST /members/:id/disable` | 9 | - |
| `POST /members/:id/enable` | 11 | - |
| `POST /company/systems/:code/sign-in` | 6 | - |
| `POST /integrations/:code/sign-in/exchange` | 2 | - |
| `PATCH /company/profile` | 11 | - |
| `PATCH /admin/tenants/:id` | 11 | - |
| `POST /admin/tenants/:id/suspend` | 8 | - |
| `POST /admin/tenants/:id/reactivate` | 7 | - |
| `POST /admin/platform-users` | 8 | - |
| `PATCH /admin/platform-users/:id/role` | 8 | - |
| `POST /admin/platform-users/:id/disable` | 9 | - |
| `POST /admin/platform-users/:id/enable` | 8 | - |
| `POST /admin/platform-users/:id/reset-mfa` | 10 | - |
<!-- query-counts:end -->
