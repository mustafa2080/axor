// بيتحمّل قبل أول رسم (script كلاسيكي في <head>) عشان الصفحة ما تومضش بوضع غير اللي المستخدم اختاره.
// ملف خارجي مش inline لأن الـ CSP بتمنع inline script (ADR-0014). نفس منطق src/lib/theme.ts:
// الداكن هو الأساس لكل زائر مهما كان إعداد جهازه (ADR-0057)، والفاتح بس لو المستخدم اختاره قبل كده.
// الموقع العام وعالم AXOR وصفحات الحساب (دخول، تسجيل، روابط البريد) داكنين دايماً (ADR-0057 و ADR-0058،
// الجولة 7): الوضع الفاتح للوحات (`/app` بعد الدخول) ودليل التصميم بس، وزرار التبديل موجود هناك بس. فالاختيار
// المخزّن ما بيتطبّقش على صفحة عامة ولا على صفحة حساب (نفس مسارات الحساب في src/lib/routes.ts).
;(function () {
  var stored = null
  try {
    stored = localStorage.getItem('axor-theme')
  } catch {
    stored = null
  }
  var themed = /^\/(app|styleguide)(\/|\.html|$)/.test(location.pathname)
  var account = /^\/app(\/|\.html|$)/.test(location.pathname) && /^#\/(login|register|forgot-password|reset-password|verify-email)([/?]|$)/.test(location.hash)
  var light = themed && !account && stored === 'light'
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark')
  // وسم theme-color في الـ HTML بلون الداكن؛ لو المستخدم مختار الفاتح بيتظبط هنا (نفس قيم THEME_COLOR).
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta && light) meta.setAttribute('content', '#f4f8fc')
})()
