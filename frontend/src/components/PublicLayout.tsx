import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LOGIN_HREF, PUBLIC_ACCOUNT_LINKS, PUBLIC_INFO_LINKS, PUBLIC_NAV, isCurrentPublicLink } from '../lib/public-nav.ts'
import { MARKETING_PATHS } from '../lib/site-routes.ts'
import { lockDarkTheme } from '../lib/useTheme.ts'
import { AiField, PageField } from '../three/AiField.tsx'
import type { PageVariant } from '../three/page-field.ts'
import { pageVariantOf } from '../lib/page-variant.ts'
import { initTilt } from '../lib/tilt.ts'
import { AiOrb } from './AiOrb.tsx'
import { IconChevronForward } from './icons.tsx'
import { NavIcon } from './NavIcon.tsx'
import { navIconKind } from '../lib/nav-icon-kind.ts'
import { SkipLink } from './SkipLink.tsx'
import { BrandMark, CircuitTrace, GridBackdrop } from './ui.tsx'
import { LAYOUT_TEXT } from '../lib/page-texts.ts'
import { usePageTexts, useSiteTexts } from '../public/useSiteTexts.ts'

// سنة الحقوق بتتحسب مرة واحدة وقت تحميل الصفحة (مش في كل render).
const COPYRIGHT_YEAR = new Date().getFullYear()
// نفس نقطة التحول في public.css: من أول العرض ده روابط الشريط ظاهرة والقائمة مش محتاجة.
const DESKTOP = '(min-width: 900px)'
// مدة خروج اللوحة: لازم تساوي --dur-2 في public.css (اللوحة بتفضل ظاهرة لحد ما تخلّص تتلاشى).
const MENU_EXIT_MS = 300
type MenuState = 'closed' | 'open' | 'closing'
/** الإغلاق مرحلتين: `closing` (اللوحة بتتلاشى) ← `closed`. اللي مش مفتوحة مبتتغيّرش. */
const leave = (state: MenuState): MenuState => (state === 'open' ? 'closing' : state)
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
  scene,
  tagline = null,
  children,
}: {
  /** عنوان الصفحة الحالية (`currentSiteAddress`) عشان رابطها يتعلّم. */
  address: string
  /** مجسّم الصفحة لو العنوان لوحده مش كفاية: صفحة نظام، وصفحات الحساب (ومنها الدخول اللي بيظهر مكان صفحة مقفولة). */
  scene?: PageVariant
  tagline?: string | null
  children: ReactNode
}) {
  const [menu, setMenu] = useState<MenuState>('closed')
  const t = usePageTexts('layout', LAYOUT_TEXT)
  const { logo } = useSiteTexts()
  // أعمدة روابط الـ footer: كلها صفحات موجودة فعلاً (نفس قوائم `public-nav.ts`).
  const footerGroups = [
    { title: t.footerSite, links: PUBLIC_NAV },
    { title: t.footerInfo, links: PUBLIC_INFO_LINKS },
    { title: t.footerAccount, links: PUBLIC_ACCOUNT_LINKS },
  ]
  const open = menu === 'open'
  const [scrolled, setScrolled] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const close = () => setMenu(leave)
  // داكن طول ما الإطار معروض؛ ولما يتشال الاختيار المخزّن بيرجع (اللوحات بتحترمه).
  useLayoutEffect(lockDarkTheme, [])
  useEffect(initTilt, [])

  // الشريط بيتغيّر شوية أول ما الصفحة تتمرّر (ظل وخط أوضح)، عشان يبان فوق المحتوى.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!open) return
    const button = toggle.current
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(leave)
    }
    // لو الشاشة كبرت والقائمة مفتوحة (تدوير الموبايل مثلاً) بتتقفل، عشان الصفحة ما تفضلش مقفولة.
    const desktop = window.matchMedia(DESKTOP)
    const onResize = () => {
      if (desktop.matches) setMenu(leave)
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

  // بعد ما اللوحة تخلّص تتلاشى بنشيلها من الشاشة (display: none في الـ CSS).
  useEffect(() => {
    if (menu !== 'closing') return
    const timer = window.setTimeout(() => setMenu('closed'), MENU_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [menu])

  const current = (href: string) => (isCurrentPublicLink(href, address) ? 'page' : undefined)
  // خلفية 3D ورا الصفحة كلها (النافبار والأقسام والـ footer): الرئيسية بمشهدها، وكل صفحة تانية بمجسّمها.
  const variant = scene ?? pageVariantOf(address)

  return (
    <div className="public-shell">
      <SkipLink />
      {variant === null ? <AiField /> : <PageField key={variant} variant={variant} />}
      <header className="site-nav" data-scrolled={scrolled ? 'true' : 'false'}>
        {/* خط ضوء بيجري على حافة الشريط التحتانية (زينة). */}
        <svg className="site-nav-scan" viewBox="0 0 100 2" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path d="M0 1H100" pathLength={1} />
        </svg>
        <div className="site-nav-inner">
          <a href={MARKETING_PATHS.home} className="site-brand" aria-label="AXOR، الرئيسية" onClick={close}>
            <BrandMark logo={logo} />
          </a>
          <nav className="site-links" aria-label="التنقل الرئيسي">
            <span className="site-links-group">
              {PUBLIC_NAV.map((link) => {
                const kind = navIconKind(link.href)
                return (
                  <a key={link.href} href={link.href} aria-current={current(link.href)}>
                    {kind === null ? null : <NavIcon kind={kind} />}
                    {link.label}
                  </a>
                )
              })}
            </span>
            <span className="site-links-actions">
              <AiOrb />
              <a href={LOGIN_HREF} aria-current={current(LOGIN_HREF)}>
                <NavIcon kind="login" />
                {t.login}
              </a>
              <a className="btn btn-primary" href={MARKETING_PATHS.plans}>
                {t.cta}
                <NavIcon kind="cta" />
              </a>
            </span>
          </nav>
          <button
            type="button"
            className="icon-btn site-menu-btn"
            ref={toggle}
            onClick={() => setMenu((state) => (state === 'open' ? 'closing' : 'open'))}
            aria-expanded={open}
            aria-controls="pub-menu"
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
          >
            {/* تلات خطوط بأطوال مختلفة بتتلم على النص وتختفي، وعلامة X مضيّة بتظهر مكانها. */}
            <span className="menu-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <svg className="menu-x" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6L18 18M18 6L6 18" pathLength={1} />
            </svg>
          </button>
        </div>
      </header>
      <nav className="site-panel has-backdrop" id="pub-menu" aria-label="قائمة الموبايل" data-open={menu === 'open' ? 'true' : menu === 'closing' ? 'closing' : 'false'}>
        <GridBackdrop />
        {/* رأس اللوحة: نواة AI مجسّمة بتلف وسطر تعريف. */}
        <div className="site-panel-head" aria-hidden="true">
          <AiOrb className="ai-orb-menu" />
          <p className="site-panel-tag">
            <span className="latin-caps">AXOR</span>
            <span>{t.menuTag}</span>
          </p>
        </div>
        <ul className="site-panel-links">
          {PUBLIC_NAV.map((link, index) => {
            const kind = navIconKind(link.href)
            return (
              <li key={link.href}>
                <a href={link.href} aria-current={current(link.href)} onClick={close}>
                  <span className="site-panel-no" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="site-panel-label">
                    {kind === null ? null : <NavIcon kind={kind} size={20} />}
                    {link.label}
                  </span>
                  <IconChevronForward size={20} />
                </a>
              </li>
            )
          })}
        </ul>
        <span className="site-panel-actions">
          <a className="btn btn-primary" href={MARKETING_PATHS.plans} onClick={close}>
            {t.cta}
            <NavIcon kind="cta" />
          </a>
          <a className="btn" href={LOGIN_HREF} onClick={close}>
            <NavIcon kind="login" />
            {t.login}
          </a>
        </span>
      </nav>
      <div className="public-main" inert={open}>
        {children}
      </div>
      <footer className="site-footer band-dark" id="site-footer" inert={open}>
        <CircuitTrace variant="line" className="site-footer-trace" />
        <div className="site-footer-inner">
          <div className="site-footer-brand">
            <BrandMark logo={logo} />
            <p className="site-footer-note">{t.footerNote}</p>
            {tagline === null || tagline.trim() === '' ? null : <p className="site-footer-tagline latin-caps">{tagline}</p>}
            <a className="btn btn-primary site-footer-cta" href={MARKETING_PATHS.plans}>
              {t.cta}
              <IconChevronForward size={16} />
            </a>
          </div>
          <nav className="site-footer-links" aria-label="روابط الموقع">
            {footerGroups.map((group) => (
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
          <p className="site-footer-legal">© {COPYRIGHT_YEAR} AXOR. {t.rights}</p>
        </div>
        <div className="site-footer-word latin-caps" aria-hidden="true" />
      </footer>
    </div>
  )
}
