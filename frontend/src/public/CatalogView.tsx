import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { ErrorNote, Loading } from '../components/ui.tsx'
import { usePublicCatalog } from './usePublicCatalog.ts'

export interface CatalogData {
  products: PublicProduct[]
  plansByProduct: Record<string, PublicPlan[]>
}

/** الكتالوج ما اتحمّلش: الرسالة وزرار الإعادة، نفسهم في كل صفحة عامة. */
export function CatalogFailed({ message, reload }: { message: string; reload: () => void }) {
  return (
    <div className="web-failed">
      <ErrorNote message={message} />
      <button type="button" className="btn" onClick={reload}>
        إعادة المحاولة
      </button>
    </div>
  )
}

/**
 * بيحمّل الكتالوج العام (من غير دخول) ويعرض حالة التحميل أو الخطأ مع إعادة المحاولة، وبعدين بيسلّم
 * البيانات للصفحة. كل صفحة عامة بتعرض أنظمة أو باقات بتعدّي من هنا عشان الحالات تبقى واحدة.
 */
export function CatalogView({ children, framed = false }: { children: (data: CatalogData) => ReactNode; /** حالات التحميل والخطأ جوه إطار الصفحة (لما الصفحة بترسم رأسها من البيانات). */ framed?: boolean }) {
  const { state, reload } = usePublicCatalog()
  const frame = (node: ReactNode) => (framed ? <div className="page web-body">{node}</div> : node)
  if (state.status === 'loading') return frame(<Loading shape="table" />)
  if (state.status === 'error') return frame(<CatalogFailed message={state.message} reload={reload} />)
  return <>{children({ products: state.products, plansByProduct: state.plansByProduct })}</>
}
