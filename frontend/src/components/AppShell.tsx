import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { SessionUser } from '../api/client.ts'
import { formatNumber } from '../lib/format.ts'
import { initTilt } from '../lib/tilt.ts'
import { CloseIcon, MenuIcon } from './icons.tsx'
import { SkipLink } from './SkipLink.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import { UserBar } from './UserBar.tsx'
import { BrandMark } from './ui.tsx'
import { PageField } from '../three/AiField.tsx'
import '../app-screens.css'
import '../support/support.css'

export interface NavItem {
  href: string
  label: string
  current: boolean
  /** عنوان المجموعة: العناصر المتتالية بنفس العنوان بتتجمّع تحته (لوحة المنصة). من غيره: قائمة واحدة. */
  group?: string
  /** عدد حاجات مستنية (طلبات من غير رد). صفر أو من غيره: مفيش رقم. */
  badge?: number
  /** أيقونة العنصر (من components/icons.tsx، مقاس 20). زخرفة جنب الاسم. */
  icon?: ReactNode
}

/** العناصر مجمّعة بترتيبها: كل مجموعة متتالية بعنوانها (أو null). */
function grouped(items: readonly NavItem[]): { title: string | null; items: NavItem[] }[] {
  const groups: { title: string | null; items: NavItem[] }[] = []
  for (const item of items) {
    const title = item.group ?? null
    const last = groups.at(-1)
    if (last !== undefined && last.title === title) last.items.push(item)
    else groups.push({ title, items: [item] })
  }
  return groups
}

/**
 * هيكل اللوحة (ADR-0057، المرجع ai-navy-direction قسم 4): قائمة جانبية على سطح كحلي (العلامة، البحث السريع،
 * عناصر بأيقونات Lucide في مجموعاتها، وبطاقة المستخدم تحت) + شريط علوي هادي فيه مكان الصفحة الحالية وزرار
 * الوضع الفاتح/الداكن + المحتوى. الصفحة الحالية بسطح --surface-3 وخط 2px بلون الإبراز. على الموبايل القائمة
 * درج بيتقفل بـ Escape أو بالضغط برا، والشريط العلوي فيه العلامة وزرار القائمة. الحالة بالـ CSS على
 * `data-drawer`، من غير media query في JS. من غير حركة ولا توهّج.
 */
export function AppShell({
  items,
  user,
  roleLabel,
  onSignOut,
  sideTool,
  barTool,
  children,
}: {
  items: readonly NavItem[]
  user: SessionUser
  roleLabel: string
  onSignOut: () => void
  /** أداة فوق عناصر القائمة الجانبية (زرار البحث السريع في لوحة المنصة). */
  sideTool?: ReactNode
  /** نفس الأداة في الشريط العلوي على الموبايل. */
  barTool?: ReactNode
  children: ReactNode
}) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const currentItem = items.find((item) => item.current)
  useEffect(initTilt, [])

  useEffect(() => {
    if (!drawerOpen) return
    closeButton.current?.focus()
    const button = menuButton.current
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      button?.focus()
    }
  }, [drawerOpen])

  return (
    <>
      {/* العقل الكروي 3D جنب رأس الصفحة في اللوحتين (المنصة والشركة). زينة؛ من غير WebGL أو مع ?3d=off مفيش كانفاس. */}
      <PageField variant="console" />
      <div className="shell" data-drawer={drawerOpen ? 'open' : 'closed'}>
        <SkipLink />
        <aside className="sidebar" id="app-sidebar">
          <div className="side-inner">
          <div className="side-head">
            <BrandMark />
            <button
              type="button"
              className="icon-btn side-close"
              ref={closeButton}
              onClick={() => setDrawerOpen(false)}
              aria-label="إغلاق القائمة"
            >
              <CloseIcon />
            </button>
          </div>
          <nav className="side-nav" aria-label="التنقل الرئيسي">
            {sideTool}
            {grouped(items).map((group, index) => (
              <div key={group.title ?? index} className="side-group" role="group" aria-label={group.title ?? undefined}>
                {group.title === null ? null : (
                  <p className="side-group-title" aria-hidden="true">
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className="side-item"
                    title={item.label}
                    aria-current={item.current ? 'page' : undefined}
                    onClick={() => setDrawerOpen(false)}
                  >
                    {item.icon === undefined ? null : (
                      <span className="side-icon" aria-hidden="true">
                        {item.icon}
                      </span>
                    )}
                    <span className="nav-label">{item.label}</span>
                    {item.badge === undefined || item.badge <= 0 ? null : (
                      <span className="count-dot">
                        {formatNumber(item.badge)}
                        <span className="sr-only"> مستني</span>
                      </span>
                    )}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <div className="side-foot">
            <UserBar user={user} roleLabel={roleLabel} onSignOut={onSignOut} />
          </div>
          </div>
        </aside>
        <button
          type="button"
          className="shell-backdrop"
          tabIndex={-1}
          aria-label="إغلاق القائمة"
          onClick={() => setDrawerOpen(false)}
        />
        <div className="shell-main">
          <header className="shell-bar">
            <span className="shell-bar-brand">
              <BrandMark />
            </span>
            {/* مكان الصفحة الحالية: المجموعة ثم الصفحة. عنوان الصفحة نفسه (h1) تحت، فالسطر ده للعين بس. */}
            {currentItem === undefined ? null : (
              <p className="shell-crumb" aria-hidden="true">
                {currentItem.group === undefined ? null : <span className="shell-crumb-group">{currentItem.group}</span>}
                <span className="shell-crumb-page">{currentItem.label}</span>
              </p>
            )}
            {barTool}
            <ThemeToggle />
            <button
              type="button"
              className="icon-btn shell-menu"
              ref={menuButton}
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls="app-sidebar"
              aria-label="فتح القائمة"
            >
              <MenuIcon />
            </button>
          </header>
          <main className="content">{children}</main>
        </div>
      </div>
    </>
  )
}
