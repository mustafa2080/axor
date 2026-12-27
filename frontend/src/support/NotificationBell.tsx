import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { IconBell } from '../components/icons.tsx'
import { DateTimeText } from '../components/Value.tsx'
import { formatNumber } from '../lib/format.ts'
import type { Notifications } from './useNotifications.ts'
import './support.css'

export interface BellLine {
  text: ReactNode
  /** الصفحة اللي السطر بيفتحها. من غيرها: السطر كلام بس. */
  href?: string
  body?: string | null
}

/**
 * الجرس في الشريط العلوي، للشركة ولموظف المنصة. `line` بتقول كل إشعار يتكتب إزاي ويفتح إيه. فتحه بيعلّم كل اللي
 * فات مقروء. بيتقفل بـ Escape أو بالضغط برا.
 */
export function NotificationBell<T extends { kind: string; id: string; at: string; unread: boolean }>({
  items,
  unread,
  markSeen,
  line,
}: Omit<Notifications<T>, 'refresh'> & { line: (item: T) => BellLine }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) === false) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return (
    <div className="bell" ref={root}>
      <button
        type="button"
        ref={button}
        className="icon-btn"
        aria-expanded={open}
        aria-controls="bell-panel"
        aria-label={unread > 0 ? `الإشعارات، ${formatNumber(unread)} جديد` : 'الإشعارات'}
        onClick={() => {
          if (!open && unread > 0) markSeen()
          setOpen(!open)
        }}
      >
        <IconBell size={20} />
        {unread > 0 ? (
          <span className="count-dot" aria-hidden="true">
            {formatNumber(unread)}
          </span>
        ) : null}
      </button>
      <section id="bell-panel" className="bell-panel panel" aria-label="الإشعارات" hidden={!open}>
        {items.length === 0 ? (
          <p className="empty-title">مفيش إشعارات.</p>
        ) : (
          <ul className="bell-list">
            {items.map((item) => {
              const { text, href, body = null } = line(item)
              return (
                <li key={`${item.kind}-${item.id}`} className={item.unread ? 'bell-item bell-unread' : 'bell-item'}>
                  {href === undefined ? (
                    <span className="cell-main">{text}</span>
                  ) : (
                    <a className="row-link" href={href} onClick={() => setOpen(false)}>
                      {text}
                    </a>
                  )}
                  {body === null ? null : (
                    <p className="bell-body" dir="auto">
                      {body}
                    </p>
                  )}
                  {/* وقت تنبيه التجديد جنب «ينتهي بعد 3 أيام» بيتقري كأنه تاريخ النهاية. */}
                  {item.kind === 'renewal' ? null : (
                    <span className="cell-sub">
                      <DateTimeText value={item.at} />
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
