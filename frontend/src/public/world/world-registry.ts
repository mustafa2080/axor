import type { ComponentType } from 'react'
import type { WorldKey } from '../../lib/world-content.ts'

export interface WorldPageProps {
  world: WorldKey
}

let registered: ComponentType<WorldPageProps> | null = null

/** للـ prerender وللاختبارات: صفحة العوالم نفسها، عشان تترسم من غير تحميل. null بيرجّع للتحميل المؤجّل. */
export function registerWorldPage(page: ComponentType<WorldPageProps> | null): void {
  registered = page
}

export function registeredWorldPage(): ComponentType<WorldPageProps> | null {
  return registered
}
