import { NOUNS, countPhrase } from '../lib/plural.ts'
import { useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { searchAdmin } from '../api/dashboard.ts'
import { SearchIcon } from '../components/icons.tsx'
import { CLOSED, GROUP_LABELS, SEARCH_MAX, commandReducer, groupedItems, isCommandShortcut, remoteQuery } from '../lib/command-box.ts'
import type { AdminNavEntry } from '../lib/dashboard.ts'

const SEARCH_DELAY_MS = 250

/** زرار فتح البحث السريع في القائمة الجانبية (بنص واختصار) وفي الشريط العلوي على الموبايل (أيقونة). */
export function CommandButton({ variant, onOpen }: { variant: 'side' | 'bar'; onOpen: () => void }) {
  if (variant === 'bar') {
    return (
      <button type="button" className="icon-btn command-open-bar" onClick={onOpen} aria-label="بحث سريع" aria-haspopup="dialog">
        <SearchIcon />
      </button>
    )
  }
  return (
    <button type="button" className="side-item command-open" onClick={onOpen} title="بحث سريع (Ctrl+K)" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
      <span className="side-icon" aria-hidden="true">
        <SearchIcon size={20} />
      </span>
      <span className="nav-label">بحث سريع</span>
      <kbd className="command-kbd">Ctrl K</kbd>
    </button>
  )
}

/**
 * صندوق البحث السريع: بيفتح بـ Ctrl+K / Cmd+K أو بالزرار. بيدوّر في صفحات اللوحة (محلي) والشركات وأعضائها
 * (GET /admin/search، من حرفين). نمط ARIA combobox + listbox: التركيز بيفضل في الحقل، والعنصر النشط بـ
 * `aria-activedescendant`؛ الأسهم و Home/End للتنقل، Enter للفتح، Escape للقفل. النافذة <dialog> أصلي، فحبس
 * التركيز ورجوعه لمكانه بعد القفل من المتصفح.
 */
export function CommandBox({ pages, open, onOpenChange }: { pages: readonly AdminNavEntry[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  // الاختصار شغّال في أي مكان في اللوحة، حتى لو التركيز جوه حقل.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isCommandShortcut(event)) return
      event.preventDefault()
      onOpenChange(!open)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  // النافذة بتتركّب وهي مفتوحة بس: مفيش <dialog> مقفول قاعد في الصفحة.
  return open ? <CommandDialog pages={pages} onClose={() => onOpenChange(false)} /> : null
}

function CommandDialog({ pages, onClose }: { pages: readonly AdminNavEntry[]; onClose: () => void }) {
  const [state, dispatch] = useReducer(commandReducer, pages, (initial) => commandReducer(commandReducer(CLOSED, { type: 'open' }), { type: 'input', query: '', pages: initial }))
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const onOpenChange = (next: boolean) => {
    if (!next) onClose()
  }

  // useLayoutEffect مش useEffect: تنضيفه بيشتغل والعنصر لسه في الصفحة، فـ close() بيرجّع التركيز لمكانه.
  // (تنضيف useEffect بييجي بعد ما العنصر اتشال، وساعتها المتصفح ما بيرجّعش التركيز.)
  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (!element.open) element.showModal()
    input.current?.focus()
    return () => {
      if (element.open) element.close()
    }
  }, [])

  // البحث في الخادم بعد مهلة قصيرة من آخر حرف. رد نص قديم بيتجاهله الـ reducer.
  const query = remoteQuery(state.query)
  useEffect(() => {
    if (!state.open || query === null) return
    let active = true
    const timer = window.setTimeout(() => {
      searchAdmin(query).then(
        (result) => {
          if (active) dispatch({ type: 'results', query, pages, result })
        },
        () => {
          if (active) dispatch({ type: 'failed', query })
        },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [state.open, query, pages])

  const activeItem = state.items[state.active]

  function choose(href: string) {
    onOpenChange(false)
    window.location.hash = href
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      dispatch({ type: 'move', by: 1 })
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      dispatch({ type: 'move', by: -1 })
    } else if (event.key === 'Home' && state.items.length > 0 && event.ctrlKey) {
      event.preventDefault()
      dispatch({ type: 'edge', to: 'first' })
    } else if (event.key === 'End' && state.items.length > 0 && event.ctrlKey) {
      event.preventDefault()
      dispatch({ type: 'edge', to: 'last' })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeItem !== undefined) choose(activeItem.href)
    }
  }

  const status =
    state.remote === 'loading'
      ? 'جاري البحث…'
      : state.remote === 'error'
        ? 'البحث في الشركات فشل. صفحات اللوحة لسه متاحة؛ جرّب تكتب تاني.'
        : state.items.length === 0
          ? 'مفيش نتائج.'
          : state.remote === 'idle' && state.query.trim() !== ''
            ? 'اكتب حرفين على الأقل للبحث في الشركات.'
            : `${countPhrase(state.items.length, NOUNS.result)}.`

  return (
    <dialog
      ref={dialog}
      className="modal command"
      aria-label="بحث سريع"
      // Escape: المتصفح بيبعت `cancel` فوراً و`close` بعدها بلحظة. الحالة بتتقفل مع `cancel` عشان Ctrl+K اللي
      // بييجي في اللحظة دي يفتح الصندوق تاني، مش يقفل صندوق المتصفح قفله خلاص.
      onCancel={() => onOpenChange(false)}
      onClose={() => onOpenChange(false)}
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false)
      }}
    >
      <div className="command-body">
        <label className="sr-only" htmlFor="command-input">
          ابحث عن شركة أو عضو أو صفحة
        </label>
        <span className="command-field-icon" aria-hidden="true">
          <SearchIcon size={20} />
        </span>
        <input
          id="command-input"
          ref={input}
          className="command-input"
          type="text"
          role="combobox"
          aria-expanded={state.items.length > 0}
          aria-controls="command-list"
          aria-autocomplete="list"
          aria-activedescendant={activeItem?.id}
          autoComplete="off"
          spellCheck={false}
          placeholder="ابحث عن شركة أو عضو أو صفحة"
          maxLength={SEARCH_MAX}
          value={state.query}
          onChange={(event) => dispatch({ type: 'input', query: event.target.value, pages })}
          onKeyDown={onKeyDown}
        />
        <div id="command-list" className="command-list" role="listbox" aria-label="النتائج">
          {groupedItems(state.items).map((group) => (
            <div key={group.group} role="group" aria-labelledby={`command-group-${group.group}`} className="command-group">
              <p id={`command-group-${group.group}`} className="command-group-label">
                {GROUP_LABELS[group.group]}
              </p>
              {group.items.map(({ item, index }) => (
                <div
                  key={item.id}
                  id={item.id}
                  role="option"
                  aria-selected={index === state.active}
                  className="command-option"
                  onMouseMove={() => {
                    if (index !== state.active) dispatch({ type: 'hover', index })
                  }}
                  onClick={() => choose(item.href)}
                >
                  <span className="command-option-label">{item.label}</span>
                  {item.detail === null ? null : <span className="command-option-detail">{item.detail}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="command-foot">
          <span role="status" aria-live="polite">
            {status}
          </span>
          <span className="command-keys" aria-hidden="true">
            ↑ ↓ للتنقل · Enter للفتح · Esc للقفل
          </span>
        </p>
      </div>
    </dialog>
  )
}
