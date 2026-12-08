/**
 * «تخطَّ إلى المحتوى»: أول عنصر في الصفحة، وبيظهر لما ياخد التركيز بالكيبورد. زرار مش رابط، لأن التنقل هنا
 * بالـ hash، ورابط زي `#main` كان هيتقري كصفحة مش موجودة.
 */
export function SkipLink() {
  function skip() {
    const main = document.querySelector('main')
    if (main === null) return
    main.setAttribute('tabindex', '-1')
    main.focus()
  }
  return (
    <button type="button" className="skip-link" onClick={skip}>
      تخطَّ إلى المحتوى
    </button>
  )
}
