export interface FilterItem {
  href: string
  label: string
  active: boolean
}

/**
 * روابط تصفية (نظام، نشاط، وضع عرض): كلها روابط عادية بتغيّر الـ hash، فتشتغل من غير JavaScript إضافي
 * وبتتشارك وبترجع بزرار الرجوع. الاختيار الحالي بيتعلّم بـ `aria-current` (وزن وخط تحته، مش لون بس).
 * `label` بيتكتب فوق الروابط وبيسمّي المجموعة لقارئ الشاشة؛ `hideLabel` لما عنوان القسم بيقول نفس الكلمة.
 */
export function FilterLinks({ label, items, hideLabel = false }: { label: string; items: readonly FilterItem[]; hideLabel?: boolean }) {
  return (
    <nav className="web-filters" aria-label={label}>
      {hideLabel ? null : (
        <p className="web-filters-label" aria-hidden="true">
          {label}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.href}>
            <a href={item.href} aria-current={item.active ? 'true' : undefined}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
