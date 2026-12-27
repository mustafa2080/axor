import { useEffect, useState } from 'react'
import { listPublicProducts } from '../api/company.ts'

/** الأنظمة لقائمة الفلتر، من الكتالوج العام (متاح لكل الأدوار). لو فشلت: قائمة فاضية، والفلتر ما بيظهرش والباقي شغّال. */
export function useProductOptions(): ReadonlyArray<{ value: string; label: string }> {
  const [options, setOptions] = useState<ReadonlyArray<{ value: string; label: string }>>([])
  useEffect(() => {
    let active = true
    listPublicProducts().then(
      (products) => {
        if (active) setOptions(products.map((product) => ({ value: product.code, label: product.name })))
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])
  return options
}
