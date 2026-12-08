// الروابط القديمة كانت كلها hash على الصفحة الرئيسية (`/#/login`، `/#/reset-password?token=...`). التطبيق
// بقى تحت `/app` (ADR-0055)، فالرابط القديم بيتحوّل هنا قبل أول رسم بدل ما الرئيسية تظهر لحظة. الصفحات
// التسويقية القديمة (`/#/faq`...) بيحوّلها كود الموقع بعد التحميل. ملف خارجي مش inline عشان الـ CSP (ADR-0014).
// نفس قاعدة `legacyRedirect` في src/lib/site-routes.ts، والاختبار بيقارن الاتنين.
;(function () {
  var hash = window.location.hash
  if (window.location.pathname !== '/' || hash.indexOf('#/') !== 0 || hash.length <= 2) return
  if (/^#\/(systems|system|trial|faq|contact|terms|privacy)(\?|$)/.test(hash)) return
  window.location.replace('/app' + hash)
})()
