import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LOGIN_HREF, PUBLIC_ACCOUNT_LINKS, PUBLIC_INFO_LINKS, PUBLIC_NAV, isCurrentPublicLink } from '../lib/public-nav.ts'
import { MARKETING_PATHS } from '../lib/site-routes.ts'
import { lockDarkTheme } from '../lib/useTheme.ts'
import { CloseIcon, MenuIcon } from './icons.tsx'
import { SkipLink } from './SkipLink.tsx'
import { BrandMark, CircuitTrace } from './ui.tsx'

// سنة الحقوق بتتحسب مرة واحدة وقت تحميل الصفحة (مش في كل render).
const COPYRIGHT_YEAR = new Date().getFullYear()
// نفس نقطة التحول في public.css: من أول العرض ده روابط الشريط ظاهرة والقائمة مش محتاجة.
const DESKTOP = '(min-width: 900px)'
/** أعمدة روابط الـ footer: كلها صفحات موجودة فعلاً (نفس قوائم `public-nav.ts`). */
const FOOTER_GROUPS = [
  { title: 'الموقع', links: PUBLIC_NAV },
  { title: 'معلومات', links: PUBLIC_INFO_LINKS },
  { title: 'الحساب', links: PUBLIC_ACCOUNT_LINKS },
] as const

/**
 * إطار الصفحات العامة (ADR-0023 وADR-0057، المرجع قسم 4): شريط تنقل زجاجي ثابت فوق (العلامة، مجموعة روابط
 * على شكل كبسولة، «دخول»، الإجراء الرئيسي، تبديل الوضع) + المحتوى + footer كحلي غامق في الوضعين عليه خط
 * دايرة كهربية. مشترك بين كل الصفحات العامة وصفحة 404، فالزائر عمره ما يشوف صفحة من غير تنقل. على الموبايل
 * الروابط في لوحة بارتفاع الشاشة: بتتقفل بـ Escape أو باختيار رابط، والتركيز بيرجع لزرار القائمة، والصفحة
 * اللي وراها بتبقى `inert` طول ما هي مفتوحة. مفيش بحث ولا تبديل لغة (الموقع عربي بس).
 * `tagline`: سطر شعار لاتيني اختياري في الـ footer، مقفول افتراضياً (المرجع قسم 8: مفيش شعار بيتقدّم كادّعاء).
 * الإطار ده داكن دايماً (ADR-0057، الجولة 7): الموقع العام وعالم AXOR وصفحات الحساب (دخول، تسجيل، روابط
 * البريد) من غير زرار ليلي/نهاري. اختيار المستخدم المخزّن ما بيتغيّرش، وبيرجع يتطبّق أول ما يدخل لوحته.
 */
export function PublicLayout({
  address,
  tagline = null,
  children,
}: {
  /** عنوان الصفحة الحالية (`currentSiteAddress`) عشان رابطها يتعلّم. */
  address: string
  tagline?: string | null
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(false)
  // داكن طول ما الإطار معروض؛ ولما يتشال الاختيار المخزّن بيرجع (اللوحات بتحترمه).
  useLayoutEffect(lockDarkTheme, [])

  useEffect(() => {
    if (!open) return
    const button = toggle.current
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    // لو الشاشة كبرت والقائمة مفتوحة (تدوير الموبايل مثلاً) بتتقفل، عشان الصفحة ما تفضلش مقفولة.
    const desktop = window.matchMedia(DESKTOP)
    const onResize = () => {
      if (desktop.matches) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    desktop.addEventListener('change', onResize)
    document.documentElement.classList.add('menu-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      desktop.removeEventListener('change', onResize)
      document.documentElement.classList.remove('menu-open')
      button?.focus()
    }
  }, [open])

  const current = (href: string) => (isCurrentPublicLink(href, address) ? 'page' : undefined)

  return (
    <div className="public-shell">
      <SkipLink />
      <header className="site-nav">
        <div className="site-nav-inner">
          <a href={MARKETING_PATHS.home} className="site-brand" aria-label="AXOR، الرئيسية" onClick={close}>
            <BrandMark />
          </a>
          <nav className="site-links" aria-label="التنقل الرئيسي">
            <span className="site-links-group">
              {PUBLIC_NAV.map((link) => (
                <a key={link.href} href={link.href} aria-current={current(link.href)}>
                  {link.label}
                </a>
              ))}
            </span>
            <span className="site-links-actions">
              <a href={LOGIN_HREF} aria-current={current(LOGIN_HREF)}>
                دخول
              </a>
              <a className="btn btn-primary" href={MARKETING_PATHS.plans}>
                ابدأ تجربتك
              </a>
            </span>
          </nav>
          <button
            type="button"
            className="icon-btn site-menu-btn"
            ref={toggle}
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="pub-menu"
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
          >
            <span className="menu-open">
              <MenuIcon />
            </span>
            <span className="menu-close">
              <CloseIcon />
            </span>
          </button>
        </div>
      </header>
      <nav className="site-panel" id="pub-menu" aria-label="قائمة الموبايل" data-open={open ? 'true' : 'false'}>
        {PUBLIC_NAV.map((link) => (
          <a key={link.href} href={link.href} aria-current={current(link.href)} onClick={close}>
            {link.label}
          </a>
        ))}
        <span className="site-panel-actions">
          <a className="btn btn-primary" href={MARKETING_PATHS.plans} onClick={close}>
            ابدأ تجربتك
          </a>
          <a className="btn" href={LOGIN_HREF} onClick={close}>
            دخول
          </a>
        </span>
      </nav>
      <div className="public-main" inert={open}>
        {children}
      </div>
      <footer className="site-footer band-dark" inert={open}>
        <CircuitTrace variant="line" className="site-footer-trace" />
        <div className="site-footer-inner">
          <div className="site-footer-brand">
            <BrandMark />
            <p className="site-footer-note">أنظمة شركتك تحت حساب واحد.</p>
            {tagline === null || tagline.trim() === '' ? null : <p className="site-footer-tagline latin-caps">{tagline}</p>}
          </div>
          <nav className="site-footer-links" aria-label="روابط الموقع">
            {FOOTER_GROUPS.map((group) => (
              <div className="site-footer-group" key={group.title}>
                <p className="site-footer-title">{group.title}</p>
                <ul>
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <a href={link.href} aria-current={current(link.href)}>
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="site-footer-base">
          <p className="site-footer-legal">© {COPYRIGHT_YEAR} AXOR. كل الحقوق محفوظة.</p>
        </div>
      </footer>
    </div>
  )
}
