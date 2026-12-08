import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { ErrorNote, Loading } from '../components/ui.tsx'
import { usePublicCatalog } from './usePublicCatalog.ts'

export interface CatalogData {
  products: PublicProduct[]
  plansByProduct: Record<string, PublicPlan[]>
}

/**
 * بيحمّل الكتالوج العام (من غير دخول) ويعرض حالة التحميل أو الخطأ مع إعادة المحاولة، وبعدين بيسلّم
 * البيانات للصفحة. كل صفحة عامة بتعرض أنظمة أو باقات بتعدّي من هنا عشان الحالات تبقى واحدة.
 */
export function CatalogView({ children, framed = false }: { children: (data: CatalogData) => ReactNode; /** حالات التحميل والخطأ جوه إطار الصفحة (لما الصفحة بترسم رأسها من البيانات). */ framed?: boolean }) {
  const { state, reload } = usePublicCatalog()
  const frame = (node: ReactNode) => (framed ? <div className="page web-body">{node}</div> : node)
  if (state.status === 'loading') return frame(<Loading shape="table" />)
  if (state.status === 'error') {
    return frame(
      <div className="web-failed">
        <ErrorNote message={state.message} />
        <button type="button" className="btn" onClick={reload}>
          إعادة المحاولة
        </button>
      </div>,
    )
  }
  return <>{children({ products: state.products, plansByProduct: state.plansByProduct })}</>
}
