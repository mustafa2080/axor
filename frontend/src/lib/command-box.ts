// صندوق البحث السريع (Ctrl+K): الحالة والانتقالات النقية. المكوّن في dashboard/CommandBox.tsx.
// النتائج ثلاث مجموعات بترتيب ثابت: صفحات اللوحة (محلية)، الشركات، أعضاء الشركات (من GET /admin/search).
import type { AdminSearchResult } from '@axor/contracts'
import type { AdminNavEntry } from './dashboard.ts'
import { companyHref } from './dashboard.ts'

export const SEARCH_MIN = 2
export const SEARCH_MAX = 100

export type CommandGroup = 'pages' | 'companies' | 'users'

export interface CommandItem {
  /** id ثابت للعنصر (بيتستخدم كـ DOM id لـ aria-activedescendant). */
  id: string
  group: CommandGroup
  label: string
  /** سطر تاني اختياري (بريد العضو واسم شركته). */
  detail: string | null
  href: string
}

export interface CommandState {
  open: boolean
  query: string
  /** idle: مفيش بحث في الخادم (النص قصير). loading: مستنيين. ready: النتائج دي للنص الحالي. error: البحث فشل. */
  remote: 'idle' | 'loading' | 'ready' | 'error'
  items: CommandItem[]
  /** رقم العنصر النشط في `items`، أو -1 لو مفيش عناصر. */
  active: number
}

export type CommandAction =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'input'; query: string; pages: readonly AdminNavEntry[] }
  | { type: 'results'; query: string; pages: readonly AdminNavEntry[]; result: AdminSearchResult }
  | { type: 'failed'; query: string }
  | { type: 'move'; by: 1 | -1 }
  | { type: 'edge'; to: 'first' | 'last' }
  | { type: 'hover'; index: number }

export const GROUP_LABELS: Readonly<Record<CommandGroup, string>> = { pages: 'صفحات اللوحة', companies: 'الشركات', users: 'أعضاء الشركات' }

/** النص اللي بيتبعت للخادم: من غير مسافات الأطراف، أو null لو أقصر من حرفين (حد الخادم). */
export function remoteQuery(raw: string): string | null {
  const text = raw.trim().slice(0, SEARCH_MAX)
  return text.length >= SEARCH_MIN ? text : null
}

/** صفحات اللوحة اللي اسمها فيه النص (كلها لو النص فاضي). */
export function matchPages(query: string, pages: readonly AdminNavEntry[]): CommandItem[] {
  const text = query.trim().toLowerCase()
  return pages
    .filter((page) => text === '' || page.label.toLowerCase().includes(text))
    .map((page) => ({ id: `cmd-page-${page.route}`, group: 'pages' as const, label: page.label, detail: null, href: page.href }))
}

function remoteItems(result: AdminSearchResult | null | undefined): CommandItem[] {
  const companies = (result?.companies ?? []).map((company) => ({
    id: `cmd-company-${company.id}`,
    group: 'companies' as const,
    label: company.name,
    detail: null,
    href: companyHref(company.id),
  }))
  const users = (result?.users ?? []).map((user) => ({
    id: `cmd-user-${user.id}`,
    group: 'users' as const,
    label: typeof user.fullName === 'string' && user.fullName.trim() !== '' ? user.fullName : user.email,
    detail: typeof user.fullName === 'string' && user.fullName.trim() !== '' ? `${user.email} · ${user.tenantName}` : user.tenantName,
    href: companyHref(user.tenantId),
  }))
  return [...companies, ...users]
}

export const CLOSED: CommandState = { open: false, query: '', remote: 'idle', items: [], active: -1 }

function clamp(index: number, length: number): number {
  return length === 0 ? -1 : Math.max(0, Math.min(index, length - 1))
}

export function commandReducer(state: CommandState, action: CommandAction): CommandState {
  switch (action.type) {
    case 'open':
      return state.open ? state : { ...CLOSED, open: true }
    case 'close':
      return CLOSED
    case 'input': {
      if (!state.open) return state
      const items = matchPages(action.query, action.pages)
      return { open: true, query: action.query, remote: remoteQuery(action.query) === null ? 'idle' : 'loading', items, active: clamp(0, items.length) }
    }
    case 'results': {
      // رد قديم (المستخدم كمّل كتابة) ما بيغيّرش حاجة.
      if (!state.open || remoteQuery(state.query) !== action.query) return state
      const items = [...matchPages(state.query, action.pages), ...remoteItems(action.result)]
      const current = state.items[state.active]?.id
      const kept = current === undefined ? -1 : items.findIndex((item) => item.id === current)
      return { ...state, remote: 'ready', items, active: kept >= 0 ? kept : clamp(0, items.length) }
    }
    case 'failed':
      if (!state.open || remoteQuery(state.query) !== action.query) return state
      return { ...state, remote: 'error' }
    case 'move': {
      const length = state.items.length
      if (!state.open || length === 0) return state
      // دوران: بعد آخر عنصر يرجع لأول واحد والعكس.
      return { ...state, active: (state.active + action.by + length) % length }
    }
    case 'edge':
      if (!state.open || state.items.length === 0) return state
      return { ...state, active: action.to === 'first' ? 0 : state.items.length - 1 }
    case 'hover':
      if (!state.open || action.index < 0 || action.index >= state.items.length) return state
      return { ...state, active: action.index }
  }
}

/** العناصر مقسّمة بمجموعاتها للعرض، ومع كل عنصر رقمه في القائمة المسطّحة. المجموعات الفاضية ما بتظهرش. */
export function groupedItems(items: readonly CommandItem[]): Array<{ group: CommandGroup; items: Array<{ item: CommandItem; index: number }> }> {
  const order: CommandGroup[] = ['pages', 'companies', 'users']
  return order
    .map((group) => ({ group, items: items.map((item, index) => ({ item, index })).filter((entry) => entry.item.group === group) }))
    .filter((entry) => entry.items.length > 0)
}

/** الاختصار: Ctrl+K أو Cmd+K (من غير Alt أو Shift). */
export function isCommandShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k'
}
