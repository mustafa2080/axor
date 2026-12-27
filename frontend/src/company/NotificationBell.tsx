import { useEffect, useRef, useState } from 'react'
import { IconBell } from '../components/icons.tsx'
import { DateTimeText } from '../components/Value.tsx'
import { formatNumber } from '../lib/format.ts'
import type { Notifications } from './useNotifications.ts'
import '../support/support.css'

/** الجرس في الشريط العلوي. فتحه بيعلّم كل اللي فات مقروء. بيتقفل بـ Escape أو بالضغط برا. */
export function NotificationBell({ items, unread, markSeen }: Notifications) {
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
            {items.map((item) => (
              <li key={`${item.kind}-${item.id}`} className={item.unread ? 'bell-item bell-unread' : 'bell-item'}>
                {item.kind === 'ticket_reply' ? (
                  <a className="row-link" href={`#/tickets?id=${item.id}`} onClick={() => setOpen(false)}>
                    رد جديد على «<bdi>{item.title}</bdi>»
                  </a>
                ) : (
                  <bdi className="cell-main">{item.title}</bdi>
                )}
                {item.body === null ? null : (
                  <p className="bell-body" dir="auto">
                    {item.body}
                  </p>
                )}
                <span className="cell-sub">
                  <DateTimeText value={item.at} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
