/** أصغر ارتفاع مقبول للنافذة بعد الظبط: تحته القطع النضيف مش مستاهل نافذة قصيرة قوي. */
const FIT_MIN = 280

/**
 * بيظبط ارتفاع نافذة محتواها أطول من الشاشة: لو شريط الأزرار اللازق واقف في نص عنصر (عنوان، سطر حقول)، النافذة
 * بتقصر لحد أول العنصر ده، فاللي ظاهر في وضع البداية سطور كاملة والباقي بالتمرير. بيفضّل حدود الأقسام
 * (`.form-rail`، `.modal-section`)، ولو القسم أطول من النافذة بينزل لأقرب سطر. القيمة خاصية CSS على العنصر
 * (CSSOM، مسموح مع CSP الصارم)، والـ CSS هو اللي بيستخدمها.
 */
export function fitModal(dialog: HTMLElement): void {
  dialog.style.removeProperty('--modal-fit')
  if (dialog.scrollHeight <= dialog.clientHeight + 1) return
  const footer = dialog.querySelector<HTMLElement>('.modal-actions')
  if (footer === null) return
  const start = dialog.scrollTop
  dialog.scrollTop = 0
  const box = dialog.getBoundingClientRect()
  const edge = footer.getBoundingClientRect().top
  const cut = (selector: string): number | null => {
    let best: number | null = null
    for (const element of dialog.querySelectorAll<HTMLElement>(selector)) {
      if (footer.contains(element) || element.contains(footer)) continue
      const rect = element.getBoundingClientRect()
      if (rect.height === 0 || rect.top >= edge - 0.5 || rect.bottom <= edge + 0.5) continue
      if (best === null || rect.top > best) best = rect.top
    }
    return best
  }
  const limit = box.height - (edge - box.top)
  let top = cut('.form-rail, .modal-section')
  if (top === null || top - box.top + limit < Math.max(FIT_MIN, box.height * 0.55)) {
    top = cut('.field, .edit-row, .edit-rows-head, .choice, .grid-2 > *, p, li, h3, h4, tr, button, a, label')
  }
  dialog.scrollTop = start
  if (top === null) return
  const height = Math.floor(top - box.top + limit)
  if (height < FIT_MIN) return
  dialog.style.setProperty('--modal-fit', `${height}px`)
}
