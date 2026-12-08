import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../../api/company.ts'
import { IconBrainCircuit, IconBuilding, IconEye, IconGlobe, IconLightbulb, IconTruck, IconUser } from '../../components/icons.tsx'
import type { IconProps } from '../../components/icons.tsx'
import { findVisibleProduct, isSubscribable } from '../../lib/public-catalog.ts'
import { MARKETING_PATHS } from '../../lib/site-routes.ts'
import { WORLD_ROUTE_OF } from '../../lib/world-content.ts'
import type { WorldKey, WorldSystem } from '../../lib/world-content.ts'
import type { CatalogState } from '../usePublicCatalog.ts'

// دوال مشتركة بين صفحات العوالم (من غير مكوّنات).

export const worldPath = (key: WorldKey) => MARKETING_PATHS[WORLD_ROUTE_OF[key]]

export const WORLD_ICON: Readonly<Record<WorldKey, (props: IconProps) => ReactNode>> = {
  hub: IconGlobe,
  future: IconGlobe,
  ai: IconBrainCircuit,
  business: IconBuilding,
  logistics: IconTruck,
  owner: IconUser,
  innovation: IconLightbulb,
  vision: IconEye,
}

/** النظام من الكتالوج العام، أو null لو الكتالوج لسه ما وصلش أو النظام مش معروض. */
export function systemOf(state: CatalogState, code: WorldSystem): PublicProduct | null {
  return state.status === 'ready' ? findVisibleProduct(state.products, code) : null
}

export function plansOf(state: CatalogState, product: PublicProduct | null): readonly PublicPlan[] {
  return state.status === 'ready' && product !== null && isSubscribable(product) ? (state.plansByProduct[product.code] ?? []) : []
}

/** اسم النظام: من الكتالوج لو معروف، وإلا الكود بحروف كبيرة (STARK، CAPRINA: الاسمين اللي صاحب المشروع قالهم). */
export function systemName(product: PublicProduct | null, code: WorldSystem): string {
  return product === null ? code.toUpperCase() : product.name
}

/**
 * رابط «شوف النظام» بيظهر للنظام المتاح بس. نظام حالته «قريباً» (أو مش معروف في الكتالوج، زي CAPRINA قبل ما
 * يتفتح) مفيش دعوة تشوفه: مفيش حاجة تتشاف لسه.
 */
export function showsSystemLink(system: WorldSystem, catalog: CatalogState): boolean {
  const product = systemOf(catalog, system)
  if (product !== null) return isSubscribable(product)
  return system === 'stark'
}
